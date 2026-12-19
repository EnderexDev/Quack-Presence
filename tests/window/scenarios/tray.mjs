// The tray panel, on its own: the app starts, the panel opens as an icon click opens it, and the
// panel is checked and captured. Owned by the tray screen task. master.mjs runs this whole
// scenario (the default export below, with its own app), then Settings' and the installer's.
// The default export then walks every state the fake feed can give (ok, error, stopped by the
// switch, no card, 4 and 5 modes, config.json invalid) plus the updater states, which only this
// process knows (instalado, atualizacao, atualizando): those are a view the page emits to itself,
// not the real updater. Each state is checked for layout (window height, overflow, pills) and
// captured as <out>/tray-<state>.jpg (tray-sim-checking.jpg is a look only: Verificar is refused).
import fs from "node:fs";
import path from "node:path";

/** Opens the panel of a running app and checks it; returns { tray, trayWin } for the next part */
export async function trayPart(b, app, facts) {
  facts.webviewArgs = app.webviewArgs;
  b.expect("WebView2 got the DevTools port from WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", app.webviewArgs.remoteDebuggingPort);
  b.expect("WebView2 kept --disable-gpu from additionalBrowserArgs", app.webviewArgs.disableGpu, app.webviewArgs.disableFeatures);

  const tray = await app.page("tray.html");
  await tray.waitFor("js:document.getElementById('estado')?.textContent.trim() === 'Card no Discord'");
  await app.togglePanel();
  const trayWin = await b.waitUntil("tray panel visible", async () => {
    const w = await app.windowOf(tray).catch(() => null);
    return w && w.info().visible ? w : null;
  });
  // tray_fit settles the height after the first draw
  await b.sleep(600);
  const trayInfo = trayWin.info();
  facts.tray = trayInfo;
  b.expect("panel is open", trayInfo.visible && !trayInfo.minimized, trayInfo.rect);
  b.expect("panel is 320 px wide (logical)", trayInfo.rect.w === Math.round(320 * trayInfo.dpi / 96), `${trayInfo.rect.w} px at ${trayInfo.dpi} dpi`);
  b.expect("panel card shows the fake feed", (await tray.text("#estado")) === "Card no Discord");
  await tray.shot("1-tray-panel");
  trayWin.print("1-tray-panel.window");
  return { tray, trayWin };
}

/** The app's own end: it exits when its stdin (presence.mjs) closes */
export async function stopApp(b, app) {
  const stopped = await app.stop();
  b.expect("tray app exits on its own when its stdin closes", !stopped.killed, `exit ${stopped.code}`);
}

/** Layout facts of the panel as drawn: what overflows, which pill name is cut, the panel height */
const LAYOUT = `(() => {
  const r = (e) => e.getBoundingClientRect();
  const shown = (e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed";
  const problems = [];
  const inside = (child, box, what) => {
    const c = r(child), b = r(box);
    if (!shown(child) || !c.width) return;
    if (c.left < b.left - 0.5 || c.right > b.right + 0.5 || c.top < b.top - 0.5 || c.bottom > b.bottom + 0.5)
      problems.push(what + " outside its box (" + [c.left, c.right, b.left, b.right].map(Math.round).join(",") + ")");
  };
  const tray = document.getElementById("tray");
  // The selectors below must match something: a stale one would make every check over it pass empty
  const panels = [...tray.querySelectorAll(":scope > .kit-panel")];
  if (panels.length !== 3) problems.push(panels.length + " .kit-panel in the tray, not 3");
  const dockBtns = document.querySelectorAll(".tray > footer.actions > button");
  if (dockBtns.length !== 5) problems.push(dockBtns.length + " buttons in the footer, not 5");
  if (!document.querySelector("#upd .kit-stat > .kit-stat-label") || !document.querySelector("#upd .kit-stat > .kit-stat-value#updver")) problems.push("the version is not a .kit-stat");
  for (const p of [...panels, tray.querySelector(".brand")]) inside(p, tray, p.className);
  for (const e of dockBtns) inside(e, e.parentElement, "dock " + (e.id || e.className));
  for (const e of document.querySelectorAll(".ver-row > *, .status > *, #upd .kit-stat > *, #upd > .kit-corner-btn, #upd > .upd-now")) inside(e, e.parentElement, "row " + (e.id || e.className));
  for (const e of document.querySelectorAll("#modes .kit-seg-btn")) inside(e, e.parentElement, "pill " + e.title);
  // The corner button (Verificar or Atualizar) never lands on the number, the text beside it or the switch
  const hit = (a, b) => { const x = r(a), y = r(b); return x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5; };
  for (const c of document.querySelectorAll("#updcheck, #updnow")) {
    if (!shown(c)) continue;
    for (const o of document.querySelectorAll("#updver, #updside, #updauto, #updmsg")) if (shown(o) && r(o).width && hit(c, o)) problems.push(c.id + " overlaps " + o.id);
  }
  // The number and the text beside it never touch
  const ver = document.getElementById("updver"), side = document.getElementById("updside");
  if (shown(side) && r(ver).right > r(side).left - 4) problems.push("updver touches updside (" + Math.round(r(ver).right) + " > " + Math.round(r(side).left) + ")");
  const pills = [...document.querySelectorAll("#modes .kit-seg-btn")];
  // The light pill sits under the chosen mode, at its size
  const pill = document.querySelector("#modes .kit-seg-pill"), on = document.querySelector("#modes .kit-seg-btn.on");
  let pillOff = null;
  if (on && pill) {
    const a = r(pill), b = r(on);
    pillOff = Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right), Math.abs(a.top - b.top), Math.abs(a.bottom - b.bottom));
  }
  return {
    panels: panels.map((p) => ({ cls: p.className, radius: getComputedStyle(p).borderRadius, blur: getComputedStyle(p).backdropFilter, shadow: getComputedStyle(p).boxShadow, bg: getComputedStyle(p).backgroundColor, h: Math.round(r(p).height * 10) / 10 })),
    pillOff,
    panelH: r(tray).height,
    docW: document.documentElement.scrollWidth,
    viewW: innerWidth,
    problems,
    pills: pills.map((p) => ({ name: p.title, on: p.classList.contains("on"), cut: p.firstElementChild.scrollWidth > p.firstElementChild.clientWidth + 0.5, hasTitle: Boolean(p.title), w: Math.round(r(p).width) })),
    estadoLines: Math.round(r(document.getElementById("estado")).height / 16.9),
  };
})()`;

const visible = (page, sel) => page.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return Boolean(e) && e.offsetParent !== null; })()`);

/** Every state of the panel, checked and captured, then Esc */
async function statesPart(b, app, tray) {
  const cfgPath = path.join(b.runDir, "dir", "config.json");
  const original = fs.readFileSync(cfgPath, "utf8");

  const ensureOpen = async () => {
    const w = await app.windowOf(tray).catch(() => null);
    if (w && w.info().visible) return w;
    // The panel hides when it loses focus, and toggle_tray ignores an open within 300 ms of that
    // hide (the icon click that closed it): open again, every 500 ms, only while it is closed
    b.log("tray panel was closed (focus lost): opening it again");
    let last = 0;
    return b.waitUntil("tray panel visible again", async () => {
      const x = await app.windowOf(tray).catch(() => null);
      if (x && x.info().visible) return x;
      if (Date.now() - last > 500) {
        last = Date.now();
        await app.togglePanel();
      }
      return null;
    });
  };

  /** The panel's layout checks, then a JPEG of the page (the window, cropped to the panel) */
  const capture = async (state, extra = {}) => {
    const win = await ensureOpen();
    // tray_fit follows the panel's height: the window must reach it before the capture
    const fitted = await b.waitUntil(`${state}: window height follows the panel`, async () => {
      const l = await tray.ev(LAYOUT);
      const info = win.info();
      const want = Math.round(Math.ceil(l.panelH) * info.dpi / 96);
      return Math.abs(info.rect.h - want) <= 1 ? { l, info, want } : null;
    }, 5000).catch(() => null);
    const l = fitted?.l ?? (await tray.ev(LAYOUT));
    const info = win.info();
    b.expect(`${state}: panel visible`, info.visible && !info.minimized);
    b.expect(`${state}: window is the panel's height`, Boolean(fitted), `${info.rect.h} px for a ${l.panelH} px panel at ${info.dpi} dpi`);
    b.expect(`${state}: panel is 320 px wide`, info.rect.w === Math.round(320 * info.dpi / 96), `${info.rect.w} px`);
    b.expect(`${state}: nothing wider than the window`, l.docW <= l.viewW, `${l.docW} > ${l.viewW}`);
    b.expect(`${state}: nothing out of its box`, !l.problems.length, l.problems.join("; "));
    b.expect(`${state}: every pill keeps its name in the title`, l.pills.every((p) => p.hasTitle));
    if (extra.noCut) b.expect(`${state}: no mode name cut`, l.pills.every((p) => !p.cut), JSON.stringify(l.pills));
    const r = await tray.send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
    const file = path.join(b.outDir, `tray-${state}.jpg`);
    fs.writeFileSync(file, Buffer.from(r.data, "base64"));
    b.log(`tray-${state}.jpg ${Math.round(fs.statSync(file).size / 1024)} KB, panel ${Math.round(l.panelH)} px, pills ${JSON.stringify(l.pills.map((p) => `${p.name}:${p.w}${p.cut ? " cut" : ""}`))}`);
    return l;
  };

  const waitText = (what, sel, text) =>
    b.waitUntil(what, async () => (await tray.text(sel)) === text, 8000).then(() => true, () => false);

  // ---- ok, the dev copy (the bench runs a copy that is not installed) ----
  let l = await capture("ok", { noCut: true });
  b.expect("ok: three modes, the active one lit", l.pills.length === 3 && l.pills.filter((p) => p.on).length === 1, JSON.stringify(l.pills));
  b.log("panels", JSON.stringify(l.panels));
  b.expect("ok: the three panels are the kit's .kit-panel: radius 20, --panel, the kit shadow, no backdrop-filter",
    l.panels.length === 3 && l.panels.every((p) => p.radius === "20px" && p.bg === "rgb(19, 19, 24)" && p.shadow === "rgba(0, 0, 0, 0.28) 0px 10px 30px 0px" && p.blur === "none"), JSON.stringify(l.panels));
  b.expect("ok: the card is drawn", await visible(tray, "#card .presence"));
  b.expect("ok: the version is the big number", /^\d+\.\d+\.\d+/.test((await tray.text("#updver")) ?? ""), await tray.text("#updver"));
  b.expect("ok: dev copy says so, no updater controls",
    (await tray.text("#updtxt")) === "Cópia de desenvolvimento" && (await visible(tray, "#updhint")) &&
      !(await visible(tray, "#updauto")) && !(await visible(tray, "#updcheck")) && !(await visible(tray, "#updnow")));
  const pillStyle = await tray.style("#modes .kit-seg-pill", ["background-color"]);
  const onStyle = await tray.style("#modes .kit-seg-btn.on", ["color"]);
  const offStyle = await tray.style("#modes .kit-seg-btn:not(.on)", ["color", "background-color"]);
  const segStyle = await tray.style("#modes .kit-seg", ["background-color"]);
  const soft = await tray.ev(`(() => { const d = document.createElement("i"); d.style.background = "var(--accent-soft)"; document.body.append(d); const v = getComputedStyle(d).backgroundColor; d.remove(); return v; })()`);
  b.expect("ok: the chosen pill is the soft indigo with the light indigo name", pillStyle?.["background-color"] === soft && onStyle?.color === "rgb(201, 202, 255)", JSON.stringify({ pillStyle, onStyle, soft }));
  b.expect("ok: the other modes keep the muted name on --surface-2", offStyle?.color === "rgb(154, 151, 143)" && offStyle?.["background-color"] === "rgba(0, 0, 0, 0)" && segStyle?.["background-color"] === "rgba(255, 255, 255, 0.08)", JSON.stringify({ offStyle, segStyle }));
  b.expect("ok: the light pill sits under the chosen mode", l.pillOff !== null && l.pillOff <= 0.5, l.pillOff);
  const label = await tray.style("#upd .kit-stat-label", ["color", "font-size"]);
  const value = await tray.style("#updver", ["color", "font-size", "font-weight"]);
  b.expect("ok: Versão is the kit's stat label, the version its value", (await tray.text("#upd .kit-stat-label")) === "Versão" && label?.color === "rgb(154, 151, 143)" && value?.color === "rgb(246, 244, 238)" && value?.["font-size"] === "44px" && value?.["font-weight"] === "300", JSON.stringify({ label, value }));
  const shell = await tray.style("#tray", ["box-shadow", "overflow", "background-color"]);
  b.expect("ok: no shadow outside the panel, inner shadows clipped", shell.overflow === "hidden" && shell["box-shadow"] === "none", JSON.stringify(shell));

  // ---- a mode picked by its pill (discreto, then normal back): the config line reaches config.json ----
  await tray.click('#modes .kit-seg-btn[title="discreto"]');
  const picked = await b.waitUntil("mode discreto saved", async () => JSON.parse(fs.readFileSync(cfgPath, "utf8")).modoAtivo === "discreto", 5000).then(() => true, () => false);
  b.expect("a pill click saves the mode in config.json", picked);
  b.expect("the light pill follows the click to discreto", await b.waitUntil("pill on discreto", async () => {
    const x = await tray.ev(LAYOUT);
    return x.pills[0]?.on && x.pillOff !== null && x.pillOff <= 0.5;
  }, 3000).then(() => true, () => false));
  await tray.click('#modes .kit-seg-btn[title="normal"]');
  await b.waitUntil("mode normal back", async () => JSON.parse(fs.readFileSync(cfgPath, "utf8")).modoAtivo === "normal", 5000).catch(() => {});

  // ---- error: Discord off, the error in the card's place ----
  app.status = { discord: false, erro: "Discord fechado ou sem resposta" };
  b.expect("error: state shown", await waitText("error state", "#estado", "Discord não conectado"));
  b.expect("error: the error line in the card's place", (await tray.text("#card .note")) === "Discord fechado ou sem resposta");
  await capture("error");

  // ---- no card: idle ----
  app.status = { card: null };
  b.expect("no card: state shown", await waitText("idle state", "#estado", "Ocioso, card escondido"));
  b.expect("no card: the card's place is gone", !(await visible(tray, "#card")));
  await capture("no-card");
  app.status = {};
  await waitText("back to ok", "#estado", "Card no Discord");

  // ---- stopped by the main switch (the real click, the config line, the feed's pausado) ----
  await tray.click("#ativo");
  b.expect("stopped: the switch turns the card off", await waitText("stopped state", "#estado", "Desligado, sem card no Discord"));
  b.expect("stopped: switch reads off", (await tray.ev(`document.getElementById("ativo").getAttribute("aria-checked")`)) === "false");
  await capture("stopped");
  await tray.click("#ativo");
  b.expect("the switch turns the card back on", await waitText("ok again", "#estado", "Card no Discord"));

  // ---- 4 and 5 modes on one line, a middle one active, one long name ----
  const cfg = JSON.parse(original);
  const base = Object.values(cfg.modos)[0];
  const withModes = (names, active) => ({ ...cfg, modoAtivo: active, modos: Object.fromEntries(names.map((n) => [n, base])) });
  fs.writeFileSync(cfgPath, JSON.stringify(withModes(["discreto", "normal", "completo", "streaming"], "completo"), null, 2));
  await b.waitUntil("4 modes", async () => (await tray.ev(`document.querySelectorAll("#modes .kit-seg-btn").length`)) === 4, 8000).catch(() => {});
  l = await capture("4-modes");
  b.expect("4 modes: one row, middle one lit", l.pills.length === 4 && l.pills[2].on, JSON.stringify(l.pills));
  b.expect("4 modes: every name whole", l.pills.every((p) => !p.cut), JSON.stringify(l.pills));
  b.expect("4 modes: the light pill under completo", l.pillOff !== null && l.pillOff <= 0.5, l.pillOff);
  fs.writeFileSync(cfgPath, JSON.stringify(withModes(["discreto", "normal", "completo", "apresentação longa", "foco"], "completo"), null, 2));
  await b.waitUntil("5 modes", async () => (await tray.ev(`document.querySelectorAll("#modes .kit-seg-btn").length`)) === 5, 8000).catch(() => {});
  l = await capture("5-modes");
  b.expect("5 modes: one row, middle one lit", l.pills.length === 5 && l.pills[2].on, JSON.stringify(l.pills));
  const rows = await tray.ev(`new Set([...document.querySelectorAll("#modes .kit-seg-btn")].map((p) => Math.round(p.getBoundingClientRect().top))).size`);
  b.expect("5 modes: the pills never wrap", rows === 1, `${rows} rows`);
  const whole = (n) => l.pills.find((p) => p.name === n)?.cut === false;
  b.expect("5 modes: the short names stay whole, only the longest lose their end", whole("normal") && whole("foco") && !whole("apresentação longa"), JSON.stringify(l.pills));
  b.expect("5 modes: the light pill under completo", l.pillOff !== null && l.pillOff <= 0.5, l.pillOff);

  // ---- the same 5 modes drawn while the panel is closed (the real start: fitPills runs hidden,
  // then again on tray-shown), with another one active ----
  const open = await app.windowOf(tray).catch(() => null);
  if (open?.info().visible) await app.togglePanel();
  b.expect("panel closed for the hidden draw", await b.waitUntil("panel closed", async () => !(await app.windowOf(tray)).info().visible, 5000).then(() => true, () => false));
  fs.writeFileSync(cfgPath, JSON.stringify(withModes(["discreto", "normal", "completo", "apresentação longa", "foco"], "foco"), null, 2));
  await b.waitUntil("5 modes redrawn hidden", () => tray.ev(`document.querySelector("#modes .kit-seg-btn.on")?.title === "foco"`), 8000).catch(() => {});
  l = await capture("5-modes-opened");
  const whole2 = (n) => l.pills.find((p) => p.name === n)?.cut === false;
  const rows2 = await tray.ev(`new Set([...document.querySelectorAll("#modes .kit-seg-btn")].map((p) => Math.round(p.getBoundingClientRect().top))).size`);
  b.expect("5 modes drawn hidden: one row, foco lit, short names whole, the longest cut",
    rows2 === 1 && l.pills[4]?.on && whole2("normal") && whole2("foco") && !whole2("apresentação longa"), JSON.stringify(l.pills));
  b.expect("5 modes drawn hidden: the light pill under foco after the opening", l.pillOff !== null && l.pillOff <= 0.5, l.pillOff);

  // ---- config.json invalid: the switch and the modes go, the panel stays whole ----
  // No click while the file is broken: the bench's config line handler parses it unguarded
  fs.writeFileSync(cfgPath, "{ quebrado");
  b.expect("config invalid: switch hidden", await b.waitUntil("switch hidden", async () => !(await visible(tray, "#ativo")), 8000).then(() => true, () => false));
  b.expect("config invalid: modes hidden", !(await visible(tray, "#modes")));
  await capture("config-invalid");
  fs.writeFileSync(cfgPath, original);
  b.expect("config restored: switch back", await b.waitUntil("switch back", () => visible(tray, "#ativo"), 8000).then(() => true, () => false));

  // ---- the updater states: a view the page emits to itself (the bench cannot reach GitHub) ----
  // Rust only emits "view" when its own view changes, so an injected one stays until restored
  const inject = (patch) =>
    tray.ev(`(async () => { const v = await window.__TAURI__.core.invoke("get_view"); const p = ${JSON.stringify(patch)}; await window.__TAURI__.event.emit("view", { ...v, ...p, config: { ...v.config, ...(p.config ?? {}) } }); return true; })()`);
  await inject({ instalado: true });
  const reached = await b.waitUntil("injected view reaches the page", () => visible(tray, "#updauto"), 5000).then(() => true, () => false);
  b.expect("an emitted view reaches the page (injection works)", reached);
  if (reached) {
    b.expect("installed: Atualizar sozinho with its switch, Verificar in the corner",
      (await tray.text("#updtxt")) === "Atualizar sozinho" && (await visible(tray, "#updcheck")) && !(await visible(tray, "#updhint")) && !(await visible(tray, "#updmsg")));
    await capture("installed");
    const corner = await tray.style("#updcheck", ["background-color", "color", "width", "height", "border-radius"]);
    b.expect("installed: Verificar is the kit's corner button (28 px, radius 9) on today's --surface-2",
      (await tray.ev(`document.getElementById("updcheck").classList.contains("kit-corner-btn")`)) && corner?.["background-color"] === "rgba(255, 255, 255, 0.08)" && corner?.color === "rgb(154, 151, 143)" && corner?.width === "28px" && corner?.["border-radius"] === "9px", JSON.stringify(corner));

    // Checking (Verificar pressed): the bench refuses Verificar, so this is the look only, set on the
    // real elements as renderUpdate() sets them while checking; it claims no behaviour
    await tray.ev(`(() => { const m = document.getElementById("updmsg"); m.textContent = "Procurando versão nova..."; m.classList.remove("hidden", "new"); document.getElementById("updcheck").disabled = true; return true; })()`);
    await capture("sim-checking");
    await tray.ev(`(() => { const m = document.getElementById("updmsg"); m.textContent = ""; m.classList.add("hidden"); document.getElementById("updcheck").disabled = false; return true; })()`);

    await inject({ instalado: true, atualizacao: "9.9.9" });
    b.expect("new version, auto on: the message, no button", await waitText("new version", "#updmsg", "Versão 9.9.9 disponível"));
    b.expect("new version, auto on: no Atualizar, no Verificar", !(await visible(tray, "#updnow")) && !(await visible(tray, "#updcheck")));
    await capture("new-version");

    await inject({ instalado: true, atualizacao: "9.9.9", config: { atualizarSozinho: false } });
    b.expect("new version, auto off: Atualizar in the corner", await b.waitUntil("updnow", () => visible(tray, "#updnow"), 5000).then(() => true, () => false));
    b.expect("new version, auto off: switch off", (await tray.ev(`document.getElementById("updauto").getAttribute("aria-checked")`)) === "false");
    const upd = await tray.style("#updnow", ["background-color"]);
    b.expect("Atualizar is the indigo apply action", upd?.["background-color"] === "rgb(150, 152, 255)", JSON.stringify(upd));
    await capture("update-button");

    await inject({ instalado: true, atualizacao: "9.9.9", atualizando: true });
    b.expect("updating: the message", await waitText("updating", "#updmsg", "Atualizando para a 9.9.9, volta em alguns segundos"));
    b.expect("updating: no corner button", !(await visible(tray, "#updnow")) && !(await visible(tray, "#updcheck")));
    await capture("updating");

    await inject({ instalado: true, configOk: false, config: null });
    b.expect("installed, config invalid: no switch, no Atualizar sozinho", await b.waitUntil("updside hidden", async () => !(await visible(tray, "#updside")), 5000).then(() => true, () => false));

    // The longest state wraps in two lines instead of cutting
    await inject({ nivel: "erro", estado: "O programa não está respondendo", linha1: "", linha2: "" });
    await waitText("long state", "#estado", "O programa não está respondendo");
    l = await capture("not-responding");
    b.expect("long state: whole, never cut", (await tray.ev(`(() => { const e = document.getElementById("estado"); return e.scrollWidth <= e.clientWidth; })()`)), `${l.estadoLines} lines`);

    // Back to the app's own view
    await tray.ev(`(async () => { await window.__TAURI__.event.emit("view", await window.__TAURI__.core.invoke("get_view")); return true; })()`);
    b.expect("the real view is back", await waitText("real view", "#updtxt", "Cópia de desenvolvimento"));
  }

  // ---- Esc still hides the panel ----
  const win = await ensureOpen();
  await tray.key("Escape");
  b.expect("Esc hides the panel", await b.waitUntil("panel hidden by Esc", () => !win.info().visible, 1500).then(() => true, () => false));
}

export default async function tray(b) {
  const facts = {};
  const app = await b.startApp();
  const { tray: page } = await trayPart(b, app, facts);
  await statesPart(b, app, page);
  await stopApp(b, app);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
