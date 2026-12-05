// The installer, on its own: its window opens on the fake installer copy, it is checked and
// captured, and its close button ends the process. Owned by the installer screen task.
// master.mjs runs this whole scenario (the default export below), after the tray's and Settings'.
//
// What the bench can reach for real: the bench starts the installer with no node on PATH, so the
// real state is "Falta o Node.js" (Instalar off). The other states (ready, installing, done, a
// long error) need setup_install, which the bench refuses: they are captured as layouts only
// (sim-*.png), by toggling on the real elements the classes render() toggles, and they claim no
// behaviour. Instalar, Trocar and Abrir are never clicked.
//
// Two runs of the installer: the first checks the screen and leaves by its close button (the
// process ends), the second minimises through the kit's button and leaves by the native close
// (WM_SYSCOMMAND SC_CLOSE, Alt+F4's path), which CloseRequested lets through when not installing.
import fs from "node:fs";
import path from "node:path";

const LOADED = "js:(() => { const t = document.getElementById('line')?.textContent.trim(); return Boolean(t) && t !== 'Carregando...'; })()";

async function open(b) {
  const setup = await b.startInstaller();
  const sp = await setup.page("setup.html");
  // The line must exist with a text of its own: a missing #line would read as loaded
  await sp.waitFor(LOADED);
  const spWin = await b.waitUntil("installer visible", async () => {
    const w = await setup.windowOf(sp).catch(() => null);
    return w && w.info().visible ? w : null;
  });
  return { setup, sp, spWin };
}

/** Layout numbers of the screen as it is now */
const layout = (sp) =>
  sp.ev(`(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(innerWidth - b.right), shown: getComputedStyle(e).display !== "none" }; };
    const body = document.querySelector(".setup-body");
    const opts = document.getElementById("opts");
    const panel = opts ? getComputedStyle(opts) : {};
    const row2 = document.querySelectorAll(".setup-row")[1];
    return {
      win: { w: innerWidth, h: innerHeight },
      bar: r(".setup-bar"), title: r(".setup-title"), controls: r(".setup-bar .window-controls"),
      close: r("#close"), min: r(".setup-bar .window-controls button[aria-label=Minimizar]"),
      body: { ...r(".setup-body"), scroll: body?.scrollHeight, client: body?.clientHeight },
      hero: r(".setup-hero"), line: r("#line"), opts: r("#opts"), install: r("#install"), open: r("#open"), progress: r("#progress"),
      panel: { bg: panel.backgroundColor, radius: panel.borderRadius, shadow: panel.boxShadow ?? "" },
      rowLine: row2 ? getComputedStyle(row2).borderTopWidth : null,
    };
  })()`);

/** Puts the page in the look of a state, on the real elements, as render() does (layout only) */
const simulate = (sp, state) =>
  sp.ev(`(() => {
    const $ = (id) => document.getElementById(id);
    const state = ${JSON.stringify(state)};
    const busy = state === "installing", done = state === "done";
    $("root").classList.toggle("done", done);
    $("close").classList.toggle("hidden", busy);
    $("opts").classList.toggle("hidden", busy || done);
    $("progress").classList.toggle("hidden", !busy);
    $("install").classList.toggle("hidden", busy || done);
    $("install").disabled = false;
    $("install").textContent = state === "error" ? "Tentar de novo" : "Instalar";
    $("open").classList.toggle("hidden", !done);
    const line = $("line");
    line.classList.toggle("bad", state === "error");
    line.textContent = {
      ready: "Versão 1.2.0. O teu T3 Code e o Roblox no card do Discord, e ele se atualiza sozinho.",
      installing: "Instalando. O card some do Discord por uns segundos.",
      done: "Pronto: a 1.2.0 está instalada. O ícone fica na bandeja, perto do relógio.",
      error: "o instalador do NSIS saiu com o código 2 em C:\\\\Users\\\\Alguem\\\\AppData\\\\Local\\\\Uma pasta com um nome bem comprido\\\\Quack Presence\\\\Quack Presence.exe: o arquivo está em uso por outro processo, feche o Quack Presence que está aberto, confira se o antivírus não segurou o arquivo e tente de novo. ".repeat(2).trim(),
    }[state];
    return true;
  })()`);

/** A condition over layout numbers: a missing element (null) fails the check with its data instead of throwing out of the scenario */
const holds = (f) => {
  try {
    return Boolean(f());
  } catch {
    return false;
  }
};

/** Waits for the process to end; past 10 s it is stopped, so a second installer never runs beside it */
async function ended(b, proc) {
  const code = await Promise.race([proc.exited, b.sleep(10000).then(() => "timeout")]);
  if (code === "timeout") await proc.stop();
  return code;
}

export async function setupPart(b, facts) {
  // ---------- Run 1: the screen, its real state, the controls, and close ----------
  const { setup, sp, spWin } = await open(b);
  const spInfo = spWin.info();
  facts.setup = spInfo;
  b.expect("installer window open", spInfo.visible, spInfo.rect);
  facts.setupDrag = { bar: await sp.dragRegion(".setup-bar"), title: await sp.dragRegion(".setup-title"), controls: await sp.dragRegion(".setup-bar .window-controls"), close: await sp.dragRegion("#close") };
  facts.setupHit = { bar: spWin.hit(Math.round(spInfo.rect.w / 2), 10), topEdge: spWin.hit(Math.round(spInfo.rect.w / 2), 1) };

  // The real state on the bench: no node on PATH
  const real = await sp.ev(`(() => ({ line: document.getElementById("line").textContent, bad: document.getElementById("line").classList.contains("bad"), installOff: document.getElementById("install").disabled, installText: document.getElementById("install").textContent }))()`);
  facts.setupState = real;
  b.expect("no node on PATH: the line says Falta o Node.js, in red, and Instalar is off", /Falta o Node\.js/.test(real.line) && real.bad && real.installOff, real);

  // The kit's window controls in the bar: minimise and close, nothing else, the old round X gone
  const ctl = await sp.ev(`(() => {
    const box = document.querySelector(".setup-bar .window-controls");
    const btns = box ? [...box.querySelectorAll("button")] : [];
    return { labels: btns.map((x) => x.getAttribute("aria-label")), kit: btns.every((x) => x.classList.contains("kit-icon-btn")), closeIsKit: document.getElementById("close")?.matches(".window-controls .close"), oldX: Boolean(document.querySelector(".setup-close, .icon-btn#close")), barHasDrag: document.querySelector(".setup-bar").hasAttribute("data-tauri-drag-region") };
  })()`);
  b.expect("bar holds the kit's Minimizar and Fechar, in that order, and nothing else", JSON.stringify(ctl.labels) === '["Minimizar","Fechar"]' && ctl.kit && ctl.closeIsKit && !ctl.oldX, ctl);
  b.expect("the bar is still the drag region; the buttons are not", ctl.barHasDrag && facts.setupDrag.bar?.self === true && facts.setupDrag.close?.self === false, facts.setupDrag);

  const L = await layout(sp);
  facts.setupLayout = L;
  b.log("layout", JSON.stringify(L));
  b.expect("bar is the kit's 44 px, buttons 30 px square, close near the right edge", holds(() => L.bar.h === 44 && L.close.w === 30 && L.close.h === 30 && L.min.w === 30 && L.close.right <= 10 && L.min.x < L.close.x), { bar: L.bar, close: L.close, min: L.min });
  b.expect("buttons sit inside the bar, centred on its height", holds(() => L.close.y >= L.bar.y && L.close.y + L.close.h <= L.bar.y + L.bar.h && Math.abs(L.close.y + L.close.h / 2 - (L.bar.y + L.bar.h / 2)) <= 1), { bar: L.bar, close: L.close });
  b.expect("options sit in the kit's loose panel (.kit-panel): --panel, radius 20 and the kit shadow, rows split by a hairline", holds(() => L.panel.bg === "rgb(19, 19, 24)" && L.panel.radius === "20px" && L.panel.shadow.includes("30px") && parseFloat(L.rowLine) > 0 && parseFloat(L.rowLine) <= 1), { panel: L.panel, rowLine: L.rowLine });
  b.expect("Instalar is not stretched: well under the content width, centred", holds(() => L.install.w < (L.body.w - 44) * 0.6 && Math.abs(L.install.x + L.install.w / 2 - L.win.w / 2) <= 2), { install: L.install, body: L.body });
  b.expect("the no-Node screen fits the window with nothing to scroll", holds(() => L.body.scroll <= L.body.client), { scroll: L.body.scroll, client: L.body.client });
  b.expect("panel and Instalar inside the window, not glued (gap >= 10)", holds(() => L.opts.y + L.opts.h + 10 <= L.install.y && L.install.y + L.install.h <= L.win.h && L.opts.x >= 16 && L.win.w - (L.opts.x + L.opts.w) >= 16), { opts: L.opts, install: L.install });

  // The options still answer a click: render() runs with the new bar (a toggle, never Trocar)
  const before = await sp.ev(`document.getElementById("desktop").getAttribute("aria-checked")`);
  await sp.click("#desktop");
  await b.sleep(200);
  const after = await sp.ev(`document.getElementById("desktop").getAttribute("aria-checked")`);
  await sp.click("#desktop");
  await b.sleep(200);
  const back = await sp.ev(`document.getElementById("desktop").getAttribute("aria-checked")`);
  b.expect("a toggle flips on click and back (render() runs)", before === "false" && after === "true" && back === "false", { before, after, back });

  await sp.shot("setup-1-nonode");
  spWin.print("setup-1-nonode.window");

  // Close turns red on hover (a mouse move through DevTools Input, never the OS mouse)
  const c = await sp.ev(`(() => { const r = document.getElementById("close").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await sp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c.x, y: c.y, button: "none" });
  await b.sleep(350);
  const hover = await sp.style("#close", ["background-color", "color"]);
  b.expect("close is red on hover", hover["background-color"] === "rgb(229, 72, 77)" && hover.color === "rgb(255, 255, 255)", hover);
  await sp.shot("setup-2-close-hover");
  await sp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 20, y: 200, button: "none" });

  // Layout-only looks of the states the bench cannot reach (sim-*): no behaviour is claimed
  for (const state of ["ready", "installing", "done", "error"]) {
    await simulate(sp, state);
    await b.sleep(state === "done" ? 450 : 150);
    const S = await layout(sp);
    b.log(`sim ${state}`, JSON.stringify({ body: S.body, install: S.install, open: S.open, line: S.line, close: S.close }));
    if (state === "installing") b.expect("sim installing: .hidden wins over the kit's display on the close button", holds(() => !S.close.shown && S.min.shown), { close: S.close, min: S.min });
    if (state === "ready") b.expect("sim ready: the screen fits with nothing to scroll", holds(() => S.body.scroll <= S.body.client), { scroll: S.body.scroll, client: S.body.client });
    if (state === "done") b.expect("sim done: Abrir is not stretched", holds(() => S.open.w < (S.body.w - 44) * 0.8), S.open);
    if (state === "error") {
      const wide = await sp.ev(`(() => { const l = document.getElementById("line"); return { lineOver: l.scrollWidth > l.clientWidth, bodyOver: document.querySelector(".setup-body").scrollWidth > document.querySelector(".setup-body").clientWidth }; })()`);
      b.expect("sim error: a long error wraps inside the window and Tentar de novo stays (the body scrolls when it must)", holds(() => S.install.shown && !wide.lineOver && !wide.bodyOver && S.install.w < (S.body.w - 44) * 0.6), { body: S.body, install: S.install, wide });
    }
    await sp.shot(`sim-${state}`);
  }

  // Back to a close button that shows, then leave by it: the process ends
  await sp.ev(`document.getElementById("close").classList.remove("hidden")`);
  await sp.click("#close");
  const code = await ended(b, setup);
  b.expect("installer's close button ends its process", code !== "timeout", `exit ${code}`);

  // ---------- Run 2: minimise, then the native close ----------
  const two = await open(b);
  const caps = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../app/src-tauri/capabilities/setup.json"), "utf8"));
  b.expect("setup capability grants core:window:allow-minimize", caps.permissions.includes("core:window:allow-minimize"), caps.permissions);
  await two.sp.click(".setup-bar .window-controls button[aria-label=Minimizar]");
  const min = await b.waitUntil("installer minimised", async () => two.spWin.info().minimized, 5000).catch(() => false);
  const toast = await two.sp.text(".toast.bad").catch(() => null);
  b.expect("minimise minimises the installer", min === true && !toast, { info: two.spWin.info(), toast });
  b.expect("minimise leaves the process running", two.setup.alive);
  two.spWin.sysClose();
  const code2 = await ended(b, two.setup);
  b.expect("the native close (Alt+F4's path) ends the installer when not installing", code2 !== "timeout", `exit ${code2}`);
}

export default async function setup(b) {
  const facts = {};
  await setupPart(b, facts);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
