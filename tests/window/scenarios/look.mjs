// The look of the three screens as numbers: the computed styles that carry it (background, colour,
// border, radius, shadow, backdrop-filter, size, padding, letter) of every piece the kit swap
// touches, written to <out>/styles.json. Run it on two builds and compare the two files with
// look-diff.mjs: a swap of parts that keeps the look changes only what the kit's own measurements
// change. Pieces are found by role, old class or kit class, so the same file reads the screens
// before and after each part moves to the kit.
//   node tests/window/run.mjs --scenario tests/window/scenarios/look.mjs --out <folder> [--exe <exe>]
//   node tests/window/scenarios/look-diff.mjs <before>/styles.json <after>/styles.json
import fs from "node:fs";
import path from "node:path";

const PROPS = [
  "background-color", "background-image", "color", "border-top-color", "border-top-width", "border-radius",
  "box-shadow", "backdrop-filter", "width", "height", "padding", "font-size", "font-weight", "letter-spacing", "line-height",
];

// Each piece by name: the selectors that find it, old and new (the first one present wins per element)
const TRAY = {
  "window (tray)": ".tray",
  "panel: now": ".tray > section.now, .tray > .kit-panel.now, .tray > .kit-card.now",
  "panel: version": "#upd",
  "dock": ".tray > footer",
  "dock buttons": ".tray > footer > button",
  "big number: version": "#updver",
  "big number label: Versão": "#upd .label, #upd .kit-stat-label",
  "corner button: Verificar": "#updcheck",
  "corner button: Atualizar": "#updnow",
  "pill": "#modes .kit-pill:not(.on), #modes .kit-seg-btn:not(.on)",
  "pill chosen": "#modes .kit-pill.on, #modes .kit-seg-btn.on",
  "pill chosen (sliding)": "#modes .kit-seg-pill",
  "switch main": "#ativo",
};
const SETTINGS = {
  "window (settings)": "#root",
  "rail": "nav",
  "rail item closed": "nav [role=tab]:not([aria-selected=true])",
  "rail item open": "nav [role=tab][aria-selected=true]",
  "rail item file": "#rail-config, #rail-log",
  "rail logo": "nav .logo",
  "strip": "header",
  "state pill": "#pill",
  "window controls": ".window-controls",
  "window control button": ".window-controls button",
  "big title": "h1",
  "big title dim": "h1 > span",
  "panels": ".body section, .side > section",
  "corner button: card config": "#card-config",
  "pill": ".pills .kit-pill:not(.on), .kit-seg .kit-seg-btn:not(.on)",
  "pill chosen": ".pills .kit-pill.on, .kit-seg .kit-seg-btn.on",
  "big number": "input.big-num, .metric input, .stat .stat-input",
  "big number label": ".metric .label, .metric .kit-stat-label, .stat .kit-stat-label",
  "big number unit": ".metric .unit, .stat .kit-stat-value small",
  "big number hint": ".metric .sub:not(.hidden), .stat .sub:not(.hidden)",
  "dock": "footer",
  "dock buttons": "footer button",
  "save": "footer .primary",
};
const SETUP = {
  "window (setup)": ".setup",
  "bar": ".setup-bar",
  "window controls": ".window-controls",
  "window control button": ".window-controls button",
  "options panel": "#opts",
  "install": "#install",
};

const dump = (page, map) =>
  page.ev(`(() => {
    const out = {};
    for (const [name, sel] of Object.entries(${JSON.stringify(map)})) {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().width > 0);
      out[name] = els.map((e) => {
        const s = getComputedStyle(e), r = e.getBoundingClientRect();
        return {
          id: (e.id || e.getAttribute("aria-label") || e.textContent.trim()).slice(0, 24),
          box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 100) / 100),
          ...Object.fromEntries(${JSON.stringify(PROPS)}.map((p) => [p, s.getPropertyValue(p)])),
        };
      });
    }
    return out;
  })()`);

/**
 * What the kit's pieces resolve to in this app, whether a screen uses them yet or not: one of each
 * is put in the page, read and taken out. Proves the tokens base.css gives the kit (the panel
 * colour, no blur, --bg under the open item and the chosen pill instead of the kit's #000).
 */
const kitProbe = (page) =>
  page.ev(`(() => {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:-2000px;top:0";
    box.innerHTML = '<div class="kit-panel"></div><div class="kit-card"></div><nav class="kit-panel kit-rail"><button class="kit-rail-item">a</button><button class="kit-rail-item on">b</button><span class="kit-rail-sep"></span></nav><h1 class="kit-title">T <span class="kit-dim">d</span></h1><div class="kit-stat"><span class="kit-stat-label">L</span><span class="kit-stat-value">3<small>min</small></span></div><button class="kit-corner-btn">c</button><button class="kit-pill">p</button><button class="kit-pill on">q</button><div class="kit-seg"><button class="kit-seg-btn on">s</button></div>';
    document.body.append(box);
    const props = ["background-color", "color", "border-top-color", "border-radius", "box-shadow", "backdrop-filter", "width", "height", "padding", "font-size", "font-weight"];
    const read = (sel) => { const s = getComputedStyle(box.querySelector(sel)); return Object.fromEntries(props.map((p) => [p, s.getPropertyValue(p)])); };
    const out = {};
    for (const sel of [".kit-panel", ".kit-card", ".kit-rail", ".kit-rail-item:not(.on)", ".kit-rail-item.on", ".kit-rail-sep", ".kit-title", ".kit-dim", ".kit-stat-label", ".kit-stat-value", ".kit-stat-value small", ".kit-corner-btn", ".kit-pill:not(.on)", ".kit-pill.on", ".kit-seg", ".kit-seg-btn.on"]) out[sel] = read(sel);
    const root = getComputedStyle(document.documentElement);
    out.vars = Object.fromEntries(["--kit-panel-bg", "--kit-blur", "--kit-card-blur", "--kit-shadow-color", "--kit-edge", "--bg", "--text", "--muted", "--line", "--surface-2", "--surface-3", "--t-fast"].map((v) => [v, root.getPropertyValue(v).trim()]));
    box.remove();
    return out;
  })()`);

/** No hover and no focus ring in a dump */
async function rest(b, page) {
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 300, button: "none" });
  await page.ev("document.activeElement?.blur()");
  await b.sleep(250);
}

export default async function look(b) {
  const out = {};
  const app = await b.startApp();
  const tray = await app.page("tray.html");
  await tray.waitFor("js:document.getElementById('estado')?.textContent.trim() === 'Card no Discord'");
  await app.togglePanel();
  await b.waitUntil("panel", async () => { const w = await app.windowOf(tray).catch(() => null); return w && w.info().visible ? w : null; });
  await b.sleep(600);
  await rest(b, tray);
  out.tray = await dump(tray, TRAY);

  // The updater's states are a view the page emits to itself, as tray.mjs does
  const inject = (patch) =>
    tray.ev(`(async () => { const v = await window.__TAURI__.core.invoke("get_view"); const p = ${JSON.stringify(patch)}; await window.__TAURI__.event.emit("view", { ...v, ...p, config: { ...v.config, ...(p.config ?? {}) } }); return true; })()`);
  await inject({ instalado: true });
  await b.waitUntil("Verificar shown", () => tray.ev(`!document.getElementById("updcheck").classList.contains("hidden")`), 5000).catch(() => {});
  await rest(b, tray);
  out.trayInstalled = await dump(tray, TRAY);
  await inject({ instalado: true, atualizacao: "9.9.9", config: { atualizarSozinho: false } });
  await b.waitUntil("Atualizar shown", () => tray.ev(`!document.getElementById("updnow").classList.contains("hidden")`), 5000).catch(() => {});
  await rest(b, tray);
  out.trayUpdate = await dump(tray, TRAY);
  await tray.ev(`(async () => { await window.__TAURI__.event.emit("view", await window.__TAURI__.core.invoke("get_view")); return true; })()`);
  b.expect("tray pieces found", out.tray["panel: now"].length === 1 && out.trayInstalled["corner button: Verificar"].length === 1 && out.trayUpdate["corner button: Atualizar"].length === 1);

  await tray.click("#settings");
  const settings = await app.page("settings.html");
  await settings.waitFor("[role=tab]");
  await b.sleep(400);
  for (const tab of ["0", "1", "2"]) {
    await settings.click(`[role=tab][data-tab="${tab}"]`);
    await settings.waitFor(`[role=tab][aria-selected=true][data-tab="${tab}"]`);
    await rest(b, settings);
    out[`settings${tab}`] = await dump(settings, SETTINGS);
  }
  // Comportamento with the three numbers corrected: the hints in red
  await settings.click(`[role=tab][data-tab="1"]`);
  await settings.waitFor(`[role=tab][aria-selected=true][data-tab="1"]`);
  const keys = await settings.ev(`[...document.querySelectorAll("input[data-key]")].map((i) => i.dataset.key)`);
  for (const key of keys) {
    await settings.ev(`(() => { const i = document.querySelector('input[data-key="${key}"]'); i.focus(); i.value = "99999"; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); i.blur(); return true; })()`);
    await b.sleep(150);
  }
  await rest(b, settings);
  out.settingsClamp = await dump(settings, SETTINGS);
  const fixes = await settings.ev(`[...document.querySelectorAll(".metric .sub.fix:not(.hidden), .stat .sub.fix:not(.hidden)")].map((s) => getComputedStyle(s).color)`);
  b.expect("settings pieces found", out.settings0.rail.length === 1 && out.settings0["rail item open"].length === 1 && out.settings1["big number"].length === 3,
    { rail: out.settings0.rail.length, numbers: out.settings1["big number"].length });
  b.expect("the three corrected-value hints show, in red", fixes.length === 3 && fixes.every((c) => c === "rgb(255, 179, 176)"), fixes);
  out.kitProbe = await kitProbe(settings);
  await settings.clickText("Cancelar");
  await b.sleep(500);

  // The 'config.json não abriu' screen: the file broken in the run folder, restored after
  const cfgPath = path.join(b.runDir, "dir", "config.json");
  const good = fs.readFileSync(cfgPath, "utf8");
  try {
    fs.writeFileSync(cfgPath, '{ "modoAtivo": ');
    await app.togglePanel();
    await b.waitUntil("panel", async () => { const w = await app.windowOf(tray).catch(() => null); return w && w.info().visible ? w : null; });
    await b.sleep(400);
    await tray.click("#settings");
    const broken = await app.page("settings.html");
    await broken.waitFor(".broken");
    await rest(b, broken);
    out.settingsBroken = await dump(broken, { ...SETTINGS, "panel: broken": ".broken", "broken action": ".broken button" });
    b.expect("broken screen pieces found", out.settingsBroken["panel: broken"].length === 1);
  } finally {
    fs.writeFileSync(cfgPath, good);
  }
  const back = await app.page("settings.html");
  await back.waitFor("[role=tab]", 10000).catch(() => {});
  await back.clickText("Cancelar");
  await b.sleep(500);
  await app.stop();

  const setup = await b.startInstaller();
  const sp = await setup.page("setup.html");
  await sp.waitFor("#close");
  await b.sleep(600);
  await rest(b, sp);
  out.setup = await dump(sp, SETUP);
  b.expect("setup pieces found", out.setup["options panel"].length === 1 && out.setup["window control button"].length === 2);
  await sp.click("#close");
  await Promise.race([setup.exited, b.sleep(10000)]);
  if (setup.alive) await setup.stop();

  fs.writeFileSync(path.join(b.outDir, "styles.json"), JSON.stringify(out, null, 2));
  b.expect("styles.json written", true);
}
