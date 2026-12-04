// The window controls of common.js (windowControls, windowStrip), proven in the real exe before
// any screen uses them: mounted by eval into today's Settings page, their icons drawn, the close
// callback fired once without closing anything else, the red hover, the maximise variant, the
// strip, and minimise last. Minimise needs core:window:allow-minimize in the window's capability
// file: with it the window must end minimised, without it the click must show the refusal toast.
import fs from "node:fs";
import path from "node:path";

const CAPS = path.resolve(import.meta.dirname, "../../../app/src-tauri/capabilities/default.json");

export default async function controls(b) {
  const canMinimize = JSON.parse(fs.readFileSync(CAPS, "utf8")).permissions.includes("core:window:allow-minimize");
  b.log(`Settings capability has core:window:allow-minimize: ${canMinimize}`);

  const app = await b.startApp();
  const tray = await app.page("tray.html");
  await tray.waitFor("js:document.getElementById('estado')?.textContent.trim() === 'Card no Discord'");
  await app.togglePanel();
  await b.sleep(600);
  await tray.click("#settings");
  const settings = await app.page("settings.html");
  await settings.waitFor(".tabs button");
  const setWin = await b.waitUntil("settings visible", async () => {
    const w = await app.windowOf(settings).catch(() => null);
    return w && w.info().visible ? w : null;
  });

  // The page's own copy of common.js (settings.js already loaded it): the same module instance
  const mounted = await settings.ev(`(async () => {
    const m = await import("./common.js");
    window.__benchClosed = 0;
    const wc = m.windowControls({ onClose: () => window.__benchClosed++ });
    wc.id = "bench-wc";
    wc.style.cssText = "position: fixed; top: 60px; right: 12px; z-index: 99";
    document.body.append(wc);
    const max = m.windowControls({ onClose: () => {}, maximize: true });
    max.id = "bench-wc-max";
    max.style.cssText = "position: fixed; top: 100px; right: 12px; z-index: 99";
    document.body.append(max);
    const strip = m.windowStrip({ onClose: () => {} });
    strip.id = "bench-strip";
    strip.style.top = "140px";
    document.body.append(strip);
    const released = await Promise.all([wc.release(), max.release(), strip.release()]).then(() => "ok", (e) => String(e));
    // The label starts as Maximizar anyway: prove the read behind it is allowed and answers
    const isMaxCall = await window.__TAURI__.window.getCurrentWindow().isMaximized().then((v) => "answered " + v, (e) => "error " + e);
    const maxLabelAfterRead = max.querySelectorAll("button")[1].getAttribute("aria-label");
    let threw = "";
    try { m.windowControls(); } catch (e) { threw = String(e); }
    await new Promise((r) => setTimeout(r, 300));
    const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
    return {
      labels: [...wc.querySelectorAll("button")].map((x) => x.getAttribute("aria-label")),
      maxLabels: [...max.querySelectorAll("button")].map((x) => x.getAttribute("aria-label")),
      stripLabels: [...strip.querySelectorAll("button")].map((x) => x.getAttribute("aria-label")),
      button: box("#bench-wc button"),
      icon: box("#bench-wc button svg"),
      closeIcon: box("#bench-wc .close svg"),
      drag: wc.getAttribute("data-tauri-drag-region"),
      buttonDrag: wc.querySelector("button").getAttribute("data-tauri-drag-region"),
      stripPos: getComputedStyle(strip).position,
      stripDrag: strip.getAttribute("data-tauri-drag-region"),
      threw,
      released,
      maxLabelAfterRead,
      isMaxCall,
    };
  })()`);
  b.log("mounted", JSON.stringify(mounted));
  b.expect("controls: minimise and close, in that order", JSON.stringify(mounted.labels) === '["Minimizar","Fechar"]', mounted.labels);
  b.expect("controls with maximize: minimise, maximise, close", JSON.stringify(mounted.maxLabels) === '["Minimizar","Maximizar","Fechar"]', mounted.maxLabels);
  b.expect("strip holds the controls and is fixed at the top", JSON.stringify(mounted.stripLabels) === '["Minimizar","Fechar"]' && mounted.stripPos === "fixed", mounted);
  b.expect("buttons are the kit's 30 px squares", mounted.button[0] === 30 && mounted.button[1] === 30, mounted.button);
  b.expect("icons are drawn at 12 px (the svg went through the parser)", mounted.icon[0] === 12 && mounted.closeIcon[0] === 12, mounted);
  b.expect("the box drags the window, the buttons do not", mounted.drag === "" && mounted.buttonDrag === null && mounted.stripDrag === "", mounted);
  b.expect("release() of controls, maximise variant and strip resolves", mounted.released === "ok", mounted.released);
  b.expect("maximise variant reads the window state: Maximizar on a window not maximised", mounted.isMaxCall === "answered false" && mounted.maxLabelAfterRead === "Maximizar", mounted);
  b.expect("windowControls without onClose refuses", /onClose/.test(mounted.threw), mounted.threw);

  // Close turns red on hover (a mouse move through DevTools Input, never the OS mouse)
  const c = await settings.ev(`(() => { const r = document.querySelector("#bench-wc .close").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await settings.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c.x, y: c.y, button: "none" });
  await b.sleep(350);
  const hover = await settings.style("#bench-wc .close", ["background-color", "color"]);
  b.expect("close is red on hover", hover["background-color"] === "rgb(229, 72, 77)" && hover.color === "rgb(255, 255, 255)", hover);
  await settings.shot("4-controls-close-hover");
  setWin.print("4-controls-close-hover.window");

  // The focus ring stays --text, not the kit's --accent: a Tab first, so the focus that follows
  // counts as keyboard focus (:focus-visible), on the maximise variant's close (never clicked)
  await settings.key("Tab");
  const ring = await settings.ev(`(() => { const e = document.querySelector("#bench-wc-max .close"); e.focus(); const s = getComputedStyle(e); const r = { visible: e.matches(":focus-visible"), color: s.outlineColor, style: s.outlineStyle }; e.blur(); return r; })()`);
  b.expect("focus ring of a window button is --text, not yellow", ring.visible && ring.style === "solid" && ring.color === "rgb(246, 244, 238)", ring);

  // The shared pieces of base.css the screens will use, drawn once over the page: panel with
  // sections and a corner button, pills on <button>s (the chosen one light), big numbers on a span
  // and an input, the state pill and the dock
  const pieces = await settings.ev(`(() => {
    const t = document.createElement("template");
    t.innerHTML = \`<div id="bench-pieces" style="position: fixed; inset: 190px 12px auto 12px; z-index: 98; display: flex; flex-direction: column; gap: 10px; padding: 10px; background: var(--bg)">
      <div class="panel">
        <div class="panel-sec panel-head"><span class="label">Versão</span><button class="kit-icon-btn" aria-label="Amostra"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M7 17 17 7M9 7h8v8"/></svg></button></div>
        <div class="panel-sec"><div class="pills caps"><button class="kit-pill">discreto</button><button class="kit-pill on">normal</button><button class="kit-pill">completo</button></div></div>
        <div class="panel-sec" style="display: flex; gap: 24px">
          <div class="metric"><span class="label">Versão</span><span class="big-num">1.2.0</span></div>
          <div class="metric"><span class="label">Ocioso</span><div class="metric-val"><input class="big-num" type="number" value="15"><span class="unit">min</span></div></div>
          <span class="state-pill live"><span class="dot live"></span>No Discord</span>
        </div>
      </div>
      <div class="dock"><span class="grow"></span><button class="btn">Cancelar</button><button class="btn primary">Salvar</button></div>
    </div>\`;
    document.body.append(t.content.firstChild);
    const s = (sel, p) => getComputedStyle(document.querySelector("#bench-pieces " + sel)).getPropertyValue(p);
    return {
      panelBg: s(".panel", "background-color"), panelRadius: s(".panel", "border-radius"), panelShadow: s(".panel", "box-shadow"),
      secLine: s(".panel-sec + .panel-sec", "border-top-width"),
      pillBg: s(".kit-pill", "background-color"), pillOnBg: s(".kit-pill.on", "background-color"), pillOnColor: s(".kit-pill.on", "color"), pillCase: s(".kit-pill", "text-transform"),
      numSize: s("span.big-num", "font-size"), numWeight: s("span.big-num", "font-weight"), inputSize: s("input.big-num", "font-size"), inputWeight: s("input.big-num", "font-weight"), inputFont: s("input.big-num", "font-family"),
      dockRadius: s(".dock", "border-radius"), dockDisplay: s(".dock", "display"), stateHeight: s(".state-pill", "height"),
    };
  })()`);
  b.log("pieces", JSON.stringify(pieces));
  b.expect("panel: --panel, kit card radius and shadow", pieces.panelBg === "rgb(19, 19, 24)" && pieces.panelRadius === "18px" && pieces.panelShadow.includes("30px"), pieces);
  // 1px reads 0.8px at 125%: Chromium snaps a border to whole device pixels
  b.expect("panel sections split by a hairline", parseFloat(pieces.secLine) > 0 && parseFloat(pieces.secLine) <= 1, pieces.secLine);
  b.expect("pills on buttons keep the kit's surface; the chosen one is light, never yellow", pieces.pillBg === "rgba(255, 255, 255, 0.08)" && pieces.pillOnBg === "rgb(246, 244, 238)" && pieces.pillOnColor === "rgb(10, 10, 12)" && pieces.pillCase === "capitalize", pieces);
  b.expect("big number thin and big, on a span and on an input", pieces.numSize === "30px" && pieces.numWeight === "300" && pieces.inputSize === "30px" && pieces.inputWeight === "300" && /Segoe UI/.test(pieces.inputFont), pieces);
  b.expect("dock is a loose panel in a row, state pill 28 px", pieces.dockRadius === "18px" && pieces.dockDisplay === "flex" && pieces.stateHeight === "28px", pieces);
  await settings.shot("5-base-pieces");
  await settings.ev(`document.getElementById("bench-pieces").remove()`);

  // Close calls the screen's callback, once, and nothing else
  await settings.click("#bench-wc .close");
  await b.sleep(300);
  const closed = await settings.ev("window.__benchClosed");
  b.expect("close fires the screen's callback once", closed === 1, `calls ${closed}`);
  b.expect("close did nothing past the callback (Settings still open)", setWin.exists() && setWin.info().visible);

  // Minimise last: a minimised window may not take the next click
  await settings.click("#bench-wc button[aria-label=Minimizar]");
  if (canMinimize) {
    const min = await b.waitUntil("Settings minimised", async () => setWin.info().minimized, 5000).catch(() => false);
    b.expect("minimise minimises the window (allow-minimize granted)", min === true, setWin.info());
  } else {
    const toast = await b.waitUntil("refusal toast", () => settings.text(".toast.bad"), 5000).catch(() => null);
    b.expect("minimise without allow-minimize: the refusal shows in a toast", toast && /minimize/i.test(toast), toast);
    b.expect("minimise without allow-minimize: the window stays", !setWin.info().minimized);
  }

  // Leave as Cancelar leaves: Settings destroyed through hide_window
  await settings.ev(`window.__TAURI__.core.invoke("hide_window")`).catch(() => {});
  await b.waitUntil("settings window gone", async () => !setWin.exists(), 5000);
  const stopped = await app.stop();
  b.expect("tray app exits on its own when its stdin closes", !stopped.killed, `exit ${stopped.code}`);
}
