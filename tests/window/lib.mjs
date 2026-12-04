// The bench API a scenario receives (see run.mjs for how to run it and what it must never do).
// This module runs inside the bench's own Windows desktop: every window it opens, finds, captures
// or asks about lives there, never on Bruno's desktop.
import { spawn, execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";

/** Commands a page may never reach: each one writes outside the run folder, opens something on Bruno's desktop or ends the app the wrong way */
const BLOCKED_COMMANDS = ["open_file", "quit", "reconnect", "set_startup", "update_now", "check_update_now", "setup_install", "setup_pick_folder", "setup_launch"];
/** Buttons click() refuses, by id or by what they say (today's ids and words; the invoke guard above is the real wall) */
const BLOCKED_IDS = ["config", "log", "quit", "reconnect", "updnow", "updcheck", "install", "pick", "open"];
const BLOCKED_WORDS = /^(instalar|trocar|abrir.*|sair.*|reconectar|atualizar|verificar)$/i;

/** WM_NCHITTEST answers, by name */
export const HIT = { "-2": "error", "-1": "transparent", 0: "nowhere", 1: "client", 2: "caption", 3: "sysmenu", 4: "growbox", 5: "menu", 6: "hscroll", 7: "vscroll", 8: "minbutton", 9: "maxbutton", 10: "left", 11: "right", 12: "top", 13: "topleft", 14: "topright", 15: "bottom", 16: "bottomleft", 17: "bottomright", 18: "border", 20: "close", 21: "help" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/** PATH without any folder that has node.exe: the app's launcher (setup::launch) can never start a presence.mjs */
function pathWithoutNode(env) {
  const key = Object.keys(env).find((k) => k.toLowerCase() === "path");
  env[key] = env[key].split(";").filter((p) => p && !fs.existsSync(path.join(p, "node.exe"))).join(";");
}

function deepMerge(a, b) {
  for (const [k, v] of Object.entries(b)) {
    if (v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object") deepMerge(a[k], v);
    else a[k] = v;
  }
  return a;
}

export function createBench(ctx) {
  const { wintool, runDir, outDir, appExe, setupExe } = ctx;
  const checks = [];
  const started = [];
  const log = (...a) => console.log("  ", ...a);

  function tool(...args) {
    let text;
    try {
      text = execFileSync(wintool, args.map(String), { encoding: "utf8", windowsHide: true }).trim();
    } catch (e) {
      // wintool exits 1 with its error as JSON on stdout: keep that message, not node's
      text = String(e.stdout ?? "").trim();
      if (!text.startsWith("{")) throw new Error(`wintool ${args[0]} failed: ${e.message}`);
    }
    const value = JSON.parse(text.split("\n").pop());
    if (value && value.error) throw new Error(`wintool ${args[0]}: ${value.error}`);
    return value;
  }

  /** Records a check; a failed one fails the run but the scenario goes on */
  function expect(name, ok, detail = "") {
    checks.push({ name, ok: Boolean(ok), detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
    log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? `  (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
    return Boolean(ok);
  }

  async function waitUntil(what, fn, timeout = 10000, every = 150) {
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      try {
        last = await fn();
        if (last) return last;
      } catch (e) {
        last = e;
      }
      await sleep(every);
    }
    throw new Error(`timed out after ${timeout} ms waiting for ${what}${last instanceof Error ? `: ${last.message}` : ""}`);
  }

  // ---------- one page, through the WebView2 DevTools protocol ----------

  async function connectPage(proc, target) {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", () => reject(new Error(`no DevTools socket for ${target.url}`)), { once: true });
    });
    let id = 0;
    const pending = new Map();
    let closed = false;
    ws.addEventListener("message", (m) => {
      const msg = JSON.parse(m.data);
      if (msg.method === "Fetch.requestPaused") return guardIpc(msg.params);
      if (msg.method === "Runtime.consoleAPICalled" && (msg.params.type === "warning" || msg.params.type === "error")) {
        consoleWarnings.push(msg.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
        return;
      }
      const p = msg.id && pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        msg.error ? p.reject(new Error(`${p.method}: ${JSON.stringify(msg.error)}`)) : p.resolve(msg.result);
      }
    });
    ws.addEventListener("close", () => {
      closed = true;
      for (const p of pending.values()) p.reject(new Error("page closed"));
      pending.clear();
    });
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        if (closed) return reject(new Error("page closed"));
        const i = ++id;
        pending.set(i, { resolve, reject, method });
        ws.send(JSON.stringify({ id: i, method, params }));
      });
    const ev = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails));
      return r.result.value;
    };
    const name = path.basename(new URL(target.url).pathname, ".html");

    // The wall. Tauri freezes window.__TAURI_INTERNALS__, so the guard sits on the wire: every call
    // of this page is a POST to http://ipc.localhost/<command>, paused here by the DevTools Fetch
    // domain. A blocked one gets Tauri's own error answer (the page's promise rejects) and never
    // reaches the app; the rest go on untouched. It holds while this page is connected.
    //
    // A faked command (page.fake) is answered here by the scenario and never reaches the app either.
    // Every answer is a well-formed Tauri response (JSON with Tauri-Response ok, or text with error):
    // a fetch that fails or a body that does not parse makes Tauri's ipc-protocol.js resend the same
    // call by postMessage, a path this guard cannot see, so a fake never fails the request.
    function guardIpc({ requestId, request }) {
      const cmd = decodeURIComponent(new URL(request.url).pathname.slice(1));
      if (request.method === "POST" && fakes.has(cmd)) return answerFake(requestId, cmd, request);
      if (!BLOCKED_COMMANDS.includes(cmd) || request.method !== "POST") {
        send("Fetch.continueRequest", { requestId }).catch(() => {});
        return;
      }
      blockedCalls.push(cmd);
      if (!probing) log(`${name}: blocked the page's call to ${cmd}`);
      send("Fetch.fulfillRequest", {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: "Content-Type", value: "text/plain" },
          { name: "Tauri-Response", value: "error" },
          { name: "Access-Control-Allow-Origin", value: "*" },
          { name: "Access-Control-Expose-Headers", value: "Tauri-Response" },
        ],
        body: Buffer.from(`bancada: ${cmd} bloqueado`).toString("base64"),
      }).catch(() => {});
    }
    const blockedCalls = [];
    /** cmd -> handler(args) returning (or resolving to) { ok: value } or { error: text } */
    const fakes = new Map();
    /** Every faked call: { cmd, args, answer, pending } in the order the page made them */
    const fakeCalls = [];
    /** Requests of a faked command answered by the fake: proof none was let through */
    const fakeStats = { seen: 0, fulfilled: 0 };
    /** console.warn and console.error of the page since Runtime.enable */
    const consoleWarnings = [];
    const fulfill = (requestId, ok, value) =>
      send("Fetch.fulfillRequest", {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: "Content-Type", value: ok ? "application/json" : "text/plain" },
          { name: "Tauri-Response", value: ok ? "ok" : "error" },
          { name: "Access-Control-Allow-Origin", value: "*" },
          { name: "Access-Control-Expose-Headers", value: "Tauri-Response" },
        ],
        // JSON.stringify(undefined) is no JSON: a command returning () answers null
        body: Buffer.from(ok ? JSON.stringify(value === undefined ? null : value) : String(value)).toString("base64"),
      });
    async function answerFake(requestId, cmd, request) {
      fakeStats.seen++;
      const call = { cmd, args: null, answer: null, pending: true };
      fakeCalls.push(call);
      let ok = false;
      let value = `bancada: o falso de ${cmd} falhou`;
      try {
        call.args = request.postData ? JSON.parse(request.postData) : null;
        const r = await fakes.get(cmd)(call.args);
        if (r && "ok" in r) [ok, value] = [true, r.ok];
        else if (r && "error" in r) value = String(r.error);
      } catch (e) {
        value = `bancada: o falso de ${cmd} falhou: ${e.message}`;
      } finally {
        call.answer = ok ? { ok: value } : { error: value };
        await fulfill(requestId, ok, value).then(() => fakeStats.fulfilled++, (e) => log(`${name}: answer to ${cmd} not sent: ${e.message}`));
        // Only once the answer is on the wire (and counted): a scenario that waits for !pending then reads fakeStats sees it
        call.pending = false;
      }
    }
    let probing = true;
    await send("Fetch.enable", { patterns: [{ urlPattern: "http://ipc.localhost/*", requestStage: "Request" }] });
    await send("Runtime.enable");
    // A window just created shows up before Tauri's scripts ran in it
    await waitUntil(`${name} Tauri API`, () => ev("Boolean(window.__TAURI__?.core) && document.readyState !== 'loading'"), 15000, 100);
    // Proof the wall stands: open_file with a name the app refuses anyway, so a miss is harmless
    const probe = await ev(`window.__TAURI__.core.invoke("open_file", { which: "bench-probe" }).then(() => "reached", (e) => String(e))`);
    if (probe !== "bancada: open_file bloqueado") throw new Error(`the IPC guard of ${name} did not hold (answer: ${probe}): refusing to drive it`);
    blockedCalls.length = 0;
    probing = false;

    const center = (sel) =>
      ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`);

    /** Why a click on sel is refused, or null: a blocked button, or a press that would start a native drag (a modal loop on the real mouse) */
    const refusal = (sel) =>
      ev(`(() => {
        const e = document.querySelector(${JSON.stringify(sel)});
        if (!e) return "no element " + ${JSON.stringify(sel)};
        const b = e.closest("button, a, [role=button], [role=switch], [role=tab]") || e;
        if (${JSON.stringify(BLOCKED_IDS)}.includes(b.id)) return "blocked button #" + b.id;
        const words = [b.textContent, b.getAttribute("aria-label"), b.getAttribute("title")].map((s) => (s || "").trim()).filter(Boolean);
        if (words.some((w) => ${BLOCKED_WORDS}.test(w))) return "blocked button: " + words[0];
        const clickable = (el) => /^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|SUMMARY)$/.test(el.tagName) || (el.hasAttribute("tabindex") && el.getAttribute("tabindex") !== "-1") || ["button","link","menuitem","tab","checkbox","radio","switch","option"].includes(el.getAttribute("role"));
        for (let el = e; el && el.nodeType === 1; el = el.parentElement) {
          const attr = el.getAttribute("data-tauri-drag-region");
          if (clickable(el) && attr === null) return null;
          if (attr === null) continue;
          if (attr === "false") return null;
          if (attr === "deep" || el === e) return "a press here starts a native window drag (data-tauri-drag-region): read dragRegion() and hit-test instead";
        }
        return null;
      })()`);

    const page = {
      name,
      url: target.url,
      send,
      ev,
      /** Commands this page tried and the guard stopped */
      blockedCalls,
      /**
       * Answers a command at the wire instead of the app, blocked ones included: handler(args)
       * returns { ok: value } or { error: text }, or a promise of one (a held call). The app never
       * sees it. Lasts while this page is connected, across reloads.
       */
      fake: (cmd, handler) => fakes.set(cmd, handler),
      fakeCalls,
      fakeStats,
      consoleWarnings,
      /** Proof the wall still stands and Tauri still sends by ipc.localhost: the guard's own answer to a blocked command */
      guardHolds: async () =>
        (await ev(`window.__TAURI__.core.invoke("open_file", { which: "bench-probe" }).then(() => "reached", (e) => String(e))`)) === "bancada: open_file bloqueado",
      /** Loads the page again (its module runs again, every call it makes goes through the guard and the fakes) */
      async reload() {
        await send("Page.reload", { ignoreCache: true });
        await sleep(300);
        await waitUntil(`${name} Tauri API after reload`, () => ev("Boolean(window.__TAURI__?.core) && document.readyState === 'complete'"), 15000, 100);
      },
      get closed() {
        return closed;
      },
      /** Waits for a selector (or a JS expression with "js:" in front) to exist and be truthy */
      waitFor: (sel, timeout = 10000) =>
        waitUntil(`${name} ${sel}`, () => ev(sel.startsWith("js:") ? sel.slice(3) : `Boolean(document.querySelector(${JSON.stringify(sel)}))`), timeout),
      exists: (sel) => ev(`Boolean(document.querySelector(${JSON.stringify(sel)}))`),
      text: (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`),
      /** Computed style of the first match: style("#tray", ["border-radius", "box-shadow"]) */
      style: (sel, props) =>
        ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const s = getComputedStyle(e); return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, s.getPropertyValue(p)])); })()`),
      /** A full click as the page sees it (mouse moved, pressed, released) through DevTools Input: never the OS mouse */
      async click(sel) {
        const no = await refusal(sel);
        if (no) throw new Error(`click(${sel}) refused: ${no}`);
        const c = await center(sel);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c.x, y: c.y, button: "none" });
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x: c.x, y: c.y, button: "left", clickCount: 1 });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: c.x, y: c.y, button: "left", clickCount: 1 });
      },
      /** The first button whose text is exactly this, clicked the same way */
      async clickText(text, scope = "button") {
        const sel = await ev(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(scope)})]; const i = all.findIndex((b) => b.textContent.trim() === ${JSON.stringify(text)}); if (i < 0) return null; all[i].setAttribute("data-bench-pick", "1"); return "[data-bench-pick]"; })()`);
        if (!sel) throw new Error(`no ${scope} with text ${text}`);
        try {
          await page.click(sel);
        } finally {
          await ev(`document.querySelector("[data-bench-pick]")?.removeAttribute("data-bench-pick")`).catch(() => {});
        }
      },
      /** A key sent to the page through DevTools Input (Escape, Enter, Tab...) */
      async key(key, code = key, vk = { Escape: 27, Enter: 13, Tab: 9 }[key] ?? 0) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
      },
      /** The element's drag region as Tauri's drag.js would read it */
      dragRegion: (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.closest("[data-tauri-drag-region]"); return r ? { attr: r.getAttribute("data-tauri-drag-region"), self: r === e } : null; })()`),
      /** The page as Chromium draws it, to out/<file>.png. Logs focus and the paused class (a window without focus pauses its animations) */
      async shot(file) {
        const r = await send("Page.captureScreenshot", { format: "png" });
        const dest = path.join(outDir, `${file}.png`);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.from(r.data, "base64"));
        const c = tool("colours", dest);
        const state = await ev(`({ focus: document.hasFocus(), paused: document.body.classList.contains("paused") })`).catch(() => ({}));
        expect(`capture ${file}.png is not blank`, c.colours > 4, `${c.w}x${c.h}, ${c.colours} colours, focus ${state.focus}, paused ${state.paused}`);
        return { file: dest, ...c, ...state };
      },
      /** Label, position and size as Tauri reports them for this page's window */
      tauriWindow: () =>
        ev(`(async () => { const w = window.__TAURI__.window.getCurrentWindow(); const p = await w.outerPosition(); const s = await w.outerSize(); return { label: w.label, x: p.x, y: p.y, w: s.width, h: s.height, scale: await w.scaleFactor() }; })()`),
      close: () => ws.close(),
    };
    return page;
  }

  // ---------- a process of the app (tray app or installer) ----------

  async function startProcess(kind, exe, args) {
    const port = await freePort();
    const udf = path.join(runDir, `udf-${kind}`);
    const temp = path.join(runDir, `temp-${kind}`);
    fs.mkdirSync(udf, { recursive: true });
    fs.mkdirSync(temp, { recursive: true });
    const env = { ...process.env };
    pathWithoutNode(env);
    Object.assign(env, {
      TEMP: temp,
      TMP: temp,
      WEBVIEW2_USER_DATA_FOLDER: udf,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      QP_BENCH: "1",
    });
    const child = spawn(exe, args, { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code ?? -1)));
    let exitCode = null;
    exited.then((c) => (exitCode = c));
    const proc = {
      kind,
      pid: child.pid,
      port,
      child,
      exited,
      get alive() {
        return exitCode === null;
      },
      lines: [],
    };
    /**
     * Closes stdin (the app reads that as presence.mjs gone and exits) and waits 8 s; past that it
     * kills the pid. { code, killed }: killed true means the app did not exit on its own.
     */
    proc.stop = async () => {
      if (!proc.alive) return { code: exitCode, killed: false };
      child.stdin.end();
      const code = await Promise.race([exited, sleep(8000).then(() => null)]);
      if (code !== null) return { code, killed: false };
      log(`${kind}: did not exit after stdin closed, killing pid ${child.pid}`);
      child.kill();
      return { code: await exited, killed: true };
    };
    child.stderr.on("data", (d) => fs.appendFileSync(path.join(runDir, `${kind}.stderr.log`), d));
    started.push(proc);
    log(`${kind}: pid ${child.pid}, DevTools port ${port}`);

    // The DevTools port answers once the WebView2 is up
    await waitUntil(`${kind} DevTools port`, async () => {
      if (!proc.alive) throw new Error(`${kind} exited with ${exitCode}`);
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      return r.ok;
    }, 30000, 300);

    // Its WebView2 runs in the run folder and nowhere else, or the bench stops here
    const procs = tool("procs", child.pid);
    const webviews = procs.filter((p) => /msedgewebview2/i.test(p.name));
    const udfs = [...new Set(webviews.map((p) => (p.cmd.match(/--user-data-dir="?([^"]+?)"?(\s|$)/) ?? [])[1]).filter(Boolean))];
    const browser = webviews.find((p) => !/--type=/.test(p.cmd));
    proc.browserArgs = browser ? browser.cmd : "";
    const inside = udfs.length > 0 && udfs.every((u) => path.resolve(u).toLowerCase().startsWith(path.resolve(runDir).toLowerCase()));
    if (!expect(`${kind}: WebView2 data folder inside the run folder`, inside, udfs.join(" | "))) {
      await proc.stop();
      throw new Error("WebView2 is using a folder outside the run: stopped");
    }
    proc.webviewArgs = {
      remoteDebuggingPort: /--remote-debugging-port=\d+/.test(proc.browserArgs),
      disableGpu: /--disable-gpu/.test(proc.browserArgs),
      disableFeatures: (proc.browserArgs.match(/--disable-features=\S+/) ?? [""])[0],
    };
    log(`${kind}: WebView2 browser args`, JSON.stringify(proc.webviewArgs));

    /** A page of this process by a piece of its URL ("tray.html"), once it exists */
    const pages = new Map();
    proc.page = async (match, timeout = 15000) => {
      const target = await waitUntil(`${kind} page ${match}`, async () => {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        return list.find((t) => t.type === "page" && t.url.includes(match));
      }, timeout);
      // One connection per page: a page opened again (Settings) is a new target with a new id
      const known = pages.get(target.id);
      if (known && !known.closed) return known;
      const page = await connectPage(proc, target);
      pages.set(target.id, page);
      return page;
    };
    /** Whether a page with that URL is still loaded */
    proc.hasPage = async (match) => {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      return list.some((t) => t.type === "page" && t.url.includes(match));
    };
    /** Every top-level window of this process on the bench desktop */
    proc.windows = () => tool("list", child.pid).filter((w) => w.class !== "IME" && w.class !== "MSCTFIME UI");
    /** The native window of a page: matched by the position and size Tauri reports for it */
    proc.windowOf = async (page) => {
      const t = await page.tauriWindow();
      const hit = proc.windows().filter((w) => w.rect.x === t.x && w.rect.y === t.y && w.rect.w === t.w && w.rect.h === t.h);
      if (hit.length === 0) throw new Error(`no native window at ${JSON.stringify(t)} for ${page.name}`);
      return nativeWindow(hit.find((w) => w.visible) ?? hit[0], t.label);
    };
    return proc;
  }

  function nativeWindow(info, label) {
    const hwnd = info.hwnd;
    return {
      hwnd,
      label,
      /** Fresh from Windows: rect, client, visible, minimized, maximized, styles, DWM attributes */
      info: () => tool("info", hwnd),
      /** Still a window (destroyed windows answer nothing) */
      exists: () => {
        try {
          return tool("info", hwnd).class !== "";
        } catch {
          return false;
        }
      },
      /** WM_NCHITTEST at x, y in window pixels (physical), sent as a message: no mouse */
      hit: (x, y) => {
        const r = tool("hittest", hwnd, Math.round(x), Math.round(y));
        return { ...r, name: HIT[r.code] ?? String(r.code) };
      },
      /** What the native X does (WM_SYSCOMMAND SC_CLOSE, a message to this window only) */
      sysClose: () => tool("sysclose", hwnd),
      /** What a double click on a native caption does (WM_NCLBUTTONDBLCLK on HTCAPTION, a message) */
      captionDoubleClick: (x, y) => tool("ncdblclick", hwnd, Math.round(x), Math.round(y)),
      /** The window as Windows draws it (PrintWindow, flag 2: full content), to out/<file>.png */
      print(file, flags = 2) {
        const dest = path.join(outDir, `${file}.png`);
        const r = tool("print", hwnd, dest, flags);
        expect(`print ${file}.png is not blank`, r.ok && r.colours > 4, `${r.w}x${r.h}, ${r.colours} colours`);
        return r;
      },
    };
  }

  // ---------- the tray app with a fake presence.mjs ----------

  /**
   * Starts the tray app from its copy in the run folder, with --dir <run>/dir. This script plays
   * presence.mjs: it holds stdin open, writes presence.status.json every second and applies
   * "config" lines to the run's config.json. status: fields merged into the fake status.
   */
  async function startApp({ status = {}, args = [], feed = true } = {}) {
    const dir = path.join(runDir, "dir");
    const cfgPath = path.join(dir, "config.json");
    const proc = await startProcess("app", appExe, ["--dir", dir, ...args]);
    proc.status = { ...status };
    /** Opens or closes the tray panel the way a click on the icon does (the bench-only command) */
    proc.togglePanel = async () => {
      const tray = await proc.page("tray.html");
      await tray.ev(`window.__TAURI__.core.invoke("bench_toggle_panel")`);
    };
    // feed false: what tests/window/try-new-exe.ps1 gives the app, stdin held and nothing else (no
    // status file, stdout read and dropped), so it sits in "O programa não está respondendo"
    if (!feed) {
      fs.rmSync(path.join(dir, "presence.status.json"), { force: true });
      proc.child.stdout.resume();
      return proc;
    }
    const writeStatus = () => {
      let cfg = {};
      try {
        cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      } catch {}
      const s = {
        t3: true, discord: true, app: "StarX Studio", erro: "", pausado: cfg.ativo === false, roblox: null,
        card: cfg.ativo === false ? null : { tipo: 3, linha1: "Programando · Quack Presence", linha2: "Testando a bancada de janelas" },
        projetos: ["Quack Presence", "Anime Astral", "Quackify", "No project"],
        ...proc.status, modo: cfg.modoAtivo, intervalo: cfg.intervaloSegundos ?? 5, pid: process.pid, at: Date.now(),
      };
      fs.writeFileSync(path.join(dir, "presence.status.json"), JSON.stringify(s));
    };
    writeStatus();
    const timer = setInterval(writeStatus, 1000);
    proc.exited.then(() => clearInterval(timer));
    readline.createInterface({ input: proc.child.stdout }).on("line", (line) => {
      if (line.startsWith("input ")) return;
      proc.lines.push(line);
      fs.appendFileSync(path.join(runDir, "app.stdout.log"), line + "\n");
      if (line.startsWith("config ")) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        fs.writeFileSync(cfgPath, JSON.stringify(deepMerge(cfg, JSON.parse(line.slice(7))), null, 2));
      }
    });
    return proc;
  }

  /** Starts the installer copy (the exe with a fake QPSETUP1 trailer), no node on its PATH */
  async function startInstaller() {
    return startProcess("setup", setupExe, []);
  }

  async function stopAll() {
    for (const p of started.reverse()) await p.stop().catch(() => {});
  }

  /** The session's last input tick and the foreground as the bench desktop sees it (read only) */
  const inputState = () => tool("input");

  /** tool() without blocking node: the fake feed and the IPC guard keep running meanwhile */
  const toolAsync = (...args) =>
    new Promise((resolve, reject) => {
      execFile(wintool, args.map(String), { encoding: "utf8", windowsHide: true, maxBuffer: 64 << 20 }, (err, stdout) => {
        const text = String(stdout ?? "").trim();
        if (!text.startsWith("{")) return reject(new Error(`wintool ${args[0]} failed: ${err?.message ?? text}`));
        const value = JSON.parse(text.split("\n").pop());
        if (value && value.error) return reject(new Error(`wintool ${args[0]}: ${value.error}`));
        resolve(value);
      });
    });

  return { expect, checks, log, sleep, waitUntil, startApp, startInstaller, stopAll, tool, toolAsync, inputState, outDir, runDir, HIT };
}
