// Does the tray panel hide by itself (the Focused(false) path in main.rs) after a click or a new
// view? The same probe for any build that has bench_toggle_panel (ed18b27 on): it never reopens
// the panel inside a trial. Each trial: the panel open and settled, one action, then the panel's
// visibility at 1.5 s and 3 s, the focus events the page saw (tauri://focus and blur, the same
// WindowEvent::Focused the Rust handler gets), and the foreground seen from the bench desktop.
// Actions: a mode button (#modes button, .seg on ed18b27, .kit-pill on master, .kit-seg-btn after the kit swap), the switch off
// and on (#ativo), config.json rewritten from outside (another modoAtivo), a "view" emitted to the
// page with nothing clicked, and an idle control. Rows go to <out>/hide-probe.json.
// Env HIDE_PROBE_TRIALS (default 6) sets the trials per action.
import fs from "node:fs";
import path from "node:path";

const TRIALS = Number(process.env.HIDE_PROBE_TRIALS ?? 6);

export default async function hideProbe(b) {
  const app = await b.startApp();
  const tray = await app.page("tray.html");
  await tray.waitFor("js:document.getElementById('estado')?.textContent.trim() === 'Card no Discord'");
  const cfgPath = path.join(b.runDir, "dir", "config.json");
  const original = fs.readFileSync(cfgPath, "utf8");
  const modeNames = Object.keys(JSON.parse(original).modos);

  // The page's own record of focus events and of what had DOM focus
  await tray.ev(`(async () => {
    window.__probe = [];
    const rec = (k) => window.__probe.push({ k, t: Date.now(), active: document.activeElement ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : null });
    await window.__TAURI__.window.getCurrentWindow().onFocusChanged(({ payload }) => rec(payload ? "tauri-focus" : "tauri-blur"));
    addEventListener("blur", () => rec("dom-window-blur"));
    addEventListener("focus", () => rec("dom-window-focus"));
    document.addEventListener("visibilitychange", () => rec("visibility-" + document.visibilityState));
    return true;
  })()`);

  // The native window, found once while open and settled, then read by its hwnd: windowOf
  // matches by rect, and tray_fit moves the window after each redraw
  await app.togglePanel();
  const panel = await b.waitUntil("panel open first", async () => {
    const w = await app.windowOf(tray).catch(() => null);
    return w && w.info().visible ? w : null;
  }, 5000);
  await b.sleep(900);
  const trayHwnd = panel.hwnd;
  const visibleNow = async () => panel.info().visible;
  let reopens = 0;

  /** The panel open, focused if the bench desktop lets it, and settled (tray_fit done) */
  const openPanel = async () => {
    if (!(await visibleNow())) {
      // toggle_tray ignores an open within 300 ms of a focus-loss hide
      await b.sleep(400);
      await app.togglePanel();
      reopens++;
      await b.waitUntil("panel open", async () => (await visibleNow()) || null, 5000);
    }
    await b.sleep(900);
  };

  const events = (since) => tray.ev(`window.__probe.filter((e) => e.t >= ${since})`);
  const pageFocus = () => tray.ev(`({ hasFocus: document.hasFocus(), active: document.activeElement ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : null })`);

  const rows = [];
  const cfgNow = () => {
    try {
      return JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    } catch {
      return {};
    }
  };
  /** What the action did, read after the 3 s: the state line, the switch and config.json */
  const effectNow = async () => ({
    estado: await tray.text("#estado"),
    switchChecked: await tray.ev(`document.getElementById("ativo").getAttribute("aria-checked")`),
    modeOn: await tray.ev(`document.querySelector("#modes button.on")?.title ?? null`),
    cfgModo: cfgNow().modoAtivo,
    cfgAtivo: cfgNow().ativo,
  });
  async function trial(action, i, run, took) {
    await openPanel();
    const before = { ...(await pageFocus()), fg: b.inputState() };
    const t0 = Date.now();
    // The 1.5 s counts from the end of the action: a click returns at once, a rewrite or an
    // emitted view returns once the page drew it
    const note = await run();
    await b.sleep(1500);
    const at15 = await visibleNow();
    const fg15 = b.inputState();
    await b.sleep(1500);
    const at30 = await visibleNow();
    const ev = await events(t0);
    const effect = await effectNow();
    const tookOk = took ? took(effect, note) : true;
    b.expect(`${action} #${i}: the action took effect`, tookOk, JSON.stringify(effect));
    const row = {
      action, i, note, effect, tookOk,
      before: { hasFocus: before.hasFocus, active: before.active, panelForeground: before.fg.foreground === trayHwnd, fgPid: before.fg.foregroundPid },
      visibleAt1500: at15, visibleAt3000: at30,
      fgAt1500: { panelForeground: fg15.foreground === trayHwnd, fgPid: fg15.foregroundPid, fg: fg15.foreground },
      events: ev.map((e) => `${e.k}@${e.t - t0}ms(${e.active})`),
    };
    rows.push(row);
    b.log(`${action} #${i}: visible 1.5s ${at15}, 3s ${at30}; before focus ${before.hasFocus} fgPanel ${row.before.panelForeground}; events ${row.events.join(" ") || "none"}`);
  }

  for (let i = 1; i <= TRIALS; i++) {
    // A mode button that is not the active one
    await trial("mode", i, async () => {
      const target = await tray.ev(`(() => { const all = [...document.querySelectorAll("#modes button")]; const k = all.findIndex((x) => !x.classList.contains("on")); return k + 1; })()`);
      const name = await tray.ev(`document.querySelector("#modes .kit-seg-btn:nth-of-type(${target})").title`);
      await tray.click(`#modes .kit-seg-btn:nth-of-type(${target})`);
      return name;
    }, (e, name) => e.modeOn === name && e.cfgModo === name);
    await trial("switch-off", i, async () => {
      await tray.click("#ativo");
      return "";
    }, (e) => e.switchChecked === "false" && e.cfgAtivo === false && e.estado === "Desligado, sem card no Discord");
    await trial("switch-on", i, async () => {
      await tray.click("#ativo");
      return "";
    }, (e) => e.switchChecked === "true" && e.cfgAtivo === true && e.estado === "Card no Discord");
    // config.json rewritten from outside: another mode active; the poll (2 s) emits the new view
    await trial("config-rewrite", i, async () => {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      const next = modeNames[(modeNames.indexOf(cfg.modoAtivo) + 1) % modeNames.length];
      fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg, modoAtivo: next }, null, 2));
      const seen = await b.waitUntil("rewrite reached the page", () => tray.ev(`document.querySelector("#modes button.on")?.title === ${JSON.stringify(next)}`), 5000).then(() => true, () => false);
      return `${next} drawn ${seen}`;
    }, (e, note) => note.endsWith("drawn true") && e.modeOn === note.split(" ")[0] && e.cfgModo === note.split(" ")[0]);
    // A new view emitted to the page with nothing clicked (the estado changes, so it redraws)
    await trial("view-emit", i, async () => {
      await tray.ev(`(async () => { const v = await window.__TAURI__.core.invoke("get_view"); await window.__TAURI__.event.emit("view", { ...v, estado: "Sonda ${i}" }); return true; })()`);
      const seen = await b.waitUntil("emitted view drawn", async () => (await tray.text("#estado")) === `Sonda ${i}`, 3000).then(() => true, () => false);
      return `drawn ${seen}`;
    }, (e) => e.estado === `Sonda ${i}`);
    // Back to the real view, then nothing at all: the control
    await tray.ev(`(async () => { await window.__TAURI__.event.emit("view", await window.__TAURI__.core.invoke("get_view")); return true; })()`);
    await trial("idle", i, async () => "");
  }
  fs.writeFileSync(cfgPath, original);

  const summary = {};
  for (const r of rows) {
    const s = (summary[r.action] ??= { trials: 0, hiddenAt1500: 0, hiddenAt3000: 0, blurEvents: 0, focusedBefore: 0, panelForegroundBefore: 0 });
    s.trials++;
    if (!r.visibleAt1500) s.hiddenAt1500++;
    if (!r.visibleAt3000) s.hiddenAt3000++;
    if (r.events.some((e) => e.startsWith("tauri-blur"))) s.blurEvents++;
    if (r.before.hasFocus) s.focusedBefore++;
    if (r.before.panelForeground) s.panelForegroundBefore++;
  }
  // Positive control: a new window of the same desktop (the installer copy) takes the focus, so
  // the panel must hide. Without it, zero hides above would not mean the panel cannot hide here.
  await openPanel();
  const ctlT0 = Date.now();
  const setup = await b.startInstaller();
  await setup.page("setup.html").catch(() => null);
  await b.sleep(1500);
  const control = { hidden: !(await visibleNow()), events: (await events(ctlT0)).map((e) => `${e.k}@${e.t - ctlT0}ms`), fg: b.inputState() };
  b.log("CONTROL installer window: " + JSON.stringify(control));
  // Measured 04/12/26 on b880cb1 and ed18b27: never hides. The bench desktop is not the input
  // desktop, so no window there is foreground (0) and another process cannot take the panel's
  // focus. The probe can see a focus loss the panel causes itself (tauri-focus fires on open,
  // tauri-blur on hide: tray-trace.mjs), not one another app causes.
  b.log(`positive control (a bench limit, not a check): installer window took the panel's focus: ${control.hidden}`);
  await setup.stop();

  const marker = await tray.ev(`document.querySelector("#modes .kit-pill") ? "kit-pill (master)" : document.querySelector("#modes .seg") ? "seg (ed18b27)" : "unknown"`);
  const version = await tray.ev(`window.__TAURI__.core.invoke("get_view").then((v) => v.versao)`);
  const exeSha = (await import("node:crypto")).createHash("sha256").update(fs.readFileSync(app.child.spawnfile)).digest("hex");
  b.log(`EXE ${exeSha} version ${version} modes ${marker}`);
  const allEvents = await tray.ev("window.__probe");
  b.log(`focus events on file: ${allEvents.length}, first ${JSON.stringify(allEvents[0] ?? null)}`);
  b.log("SUMMARY " + JSON.stringify(summary));
  b.log(`reopens by the probe between trials: ${reopens}`);
  fs.writeFileSync(path.join(b.outDir, "hide-probe.json"), JSON.stringify({ exeSha, version, marker, summary, reopens, control, allEvents, rows }, null, 2));
  b.expect("probe ran every trial", rows.length === TRIALS * 6, `${rows.length} rows`);
  await app.stop();
}
