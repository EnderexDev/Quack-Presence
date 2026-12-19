// The accent (Astra 6.3, 19/12/26): the same captures and computed colours on two builds, for a
// before and after of the indigo in selection, focus and the apply action. Works on the release exe
// and on the Dev exe (--features dev-app): Dev opens Settings on start and has no installer mode.
//   node tests/window/run.mjs --scenario tests/window/scenarios/accent.mjs --out <folder> [--exe <exe>]
// Writes <out>/accent.json with the colours of each piece; the captures are accent-*.png.
import fs from "node:fs";
import path from "node:path";

// Every piece the accent touches, read as computed colours
const COLOURS = `(() => {
  const read = (sel, props) => {
    const e = document.querySelector(sel);
    if (!e) return null;
    const s = getComputedStyle(e);
    return Object.fromEntries(props.map((p) => [p, s.getPropertyValue(p)]));
  };
  const out = {};
  const pieces = {
    "primary button": [".btn.primary:not(.hidden)", ["background-color", "color"]],
    "main switch on": [".tog.main:not(.off)", ["background-color"]],
    "switch on": [".tog:not(.off):not(.main)", ["background-color"]],
    "rail item open": [".kit-rail-item.on", ["background-color", "color", "box-shadow"]],
    "seg chosen": [".kit-seg:not(:has(.kit-seg-pill)) .kit-seg-btn.on", ["background-color", "color", "box-shadow"]],
    "seg chosen pill": [".kit-seg-pill", ["background-color", "box-shadow"]],
    "seg chosen label": [".kit-seg-btn.on", ["color"]],
    "pill chosen": [".kit-pill.on", ["background-color", "color", "box-shadow", "border-top-color"]],
    "wordmark": [".wordmark", ["background-image"]],
    "live dot": [".dot.live", ["background-color"]],
    "focused": [":focus-visible", ["outline-color", "outline-style", "outline-width"]],
  };
  for (const [name, [sel, props]] of Object.entries(pieces)) out[name] = read(sel, props);
  out.dev = document.documentElement.classList.contains("dev");
  return out;
})()`;

/** Tabs through the page until the focused element matches sel (keyboard focus, so :focus-visible) */
async function tabTo(b, page, sel) {
  for (let i = 0; i < 40; i++) {
    await page.key("Tab");
    await b.sleep(40);
    if (await page.ev(`Boolean(document.activeElement?.matches(${JSON.stringify(sel)}))`)) return true;
  }
  return false;
}

async function park(b, page) {
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 400, y: 2, button: "none" });
  await page.ev("document.activeElement?.blur()");
  await b.sleep(250);
}

async function centre(page, sel) {
  return page.ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
}

export default async function accent(b) {
  const facts = {};
  const app = await b.startApp();
  const tray = await app.page("tray.html");
  // The state of the bench's feed (release) or of Dev's sample, never a passing one: under load the
  // panel can show "O programa não está respondendo" before the first fake status arrives
  await tray.waitFor("js:['Card no Discord', 'Simulação local'].includes(document.getElementById('estado')?.textContent.trim())");
  const dev = await tray.ev(`document.documentElement.classList.contains("dev")`);
  facts.dev = dev;
  b.log("dev build:", dev);

  await app.togglePanel();
  await b.waitUntil("tray panel visible", async () => {
    const w = await app.windowOf(tray).catch(() => null);
    return w && w.info().visible ? w : null;
  });
  await b.sleep(700);
  await tray.shot("accent-tray");
  facts.tray = await tray.ev(COLOURS);
  b.expect("tray: keyboard focus reaches a mode", await tabTo(b, tray, "#modes .kit-seg-btn:not(.on)"));
  await b.sleep(200);
  facts.trayFocus = await tray.ev(COLOURS);
  await tray.shot("accent-tray-focus");
  await tray.ev("document.activeElement?.blur()");

  // Settings: Dev opens it on start, release from the panel's button
  if (!dev) await tray.click("#settings");
  const settings = await app.page("settings.html");
  await settings.waitFor(".tabs button");
  await b.sleep(600);
  for (const [i, name] of [[0, "card"], [1, "comportamento"], [2, "projetos"]]) {
    await settings.click(`.tabs button[data-tab="${i}"]`);
    await park(b, settings);
    await settings.shot(`accent-settings-${i + 1}-${name}`);
    facts[`settings-${name}`] = await settings.ev(COLOURS);
  }
  await settings.click(`.tabs button[data-tab="0"]`);
  await park(b, settings);
  b.expect("settings: keyboard focus reaches a pill", await tabTo(b, settings, ".kit-pill:not(.on), .kit-seg-btn:not(.on)"));
  await b.sleep(200);
  facts.settingsFocus = await settings.ev(COLOURS);
  await settings.shot("accent-settings-focus");
  await settings.ev("document.activeElement?.blur()");

  // Salvar: hover, then pressed (the press is released away from it, so nothing is saved)
  const save = await centre(settings, ".foot .btn.primary");
  await settings.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: save.x, y: save.y, button: "none" });
  await b.sleep(300);
  facts.saveHover = await settings.style(".foot .btn.primary", ["background-color", "color"]);
  await settings.shot("accent-settings-save-hover");
  await settings.send("Input.dispatchMouseEvent", { type: "mousePressed", x: save.x, y: save.y, button: "left", clickCount: 1 });
  await b.sleep(120);
  facts.savePressed = await settings.style(".foot .btn.primary", ["background-color", "color", "transform"]);
  await settings.shot("accent-settings-save-pressed");
  await settings.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 400, y: 2, button: "left" });
  await settings.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 400, y: 2, button: "left", clickCount: 1 });
  await b.sleep(200);
  await app.stop();

  if (!dev) {
    const setup = await b.startInstaller();
    const sp = await setup.page("setup.html");
    // The page starts on "Carregando...": wait for the real state first, so it cannot overwrite the look forced below
    await sp.waitFor("js:(() => { const t = document.getElementById('line')?.textContent.trim(); return Boolean(t) && t !== 'Carregando...'; })()");
    await b.sleep(500);
    // The look of Instalar on, and of the bar while installing (layout only, as setup.mjs simulates)
    await sp.ev(`(() => { const i = document.getElementById("install"); i.disabled = false; document.getElementById("line").classList.remove("bad"); document.getElementById("line").textContent = "Versão 1.3.2. O teu T3 Code e o Roblox no card do Discord, e ele se atualiza sozinho."; })()`);
    await park(b, sp);
    await sp.shot("accent-setup-ready");
    facts.setup = await sp.ev(COLOURS);
    await sp.ev(`(() => { for (const id of ["opts", "install"]) document.getElementById(id).classList.add("hidden"); document.getElementById("progress").classList.remove("hidden"); document.getElementById("close").classList.add("hidden"); document.getElementById("line").textContent = "Instalando. O card some do Discord por uns segundos."; })()`);
    await b.sleep(300);
    await sp.shot("accent-setup-installing");
    facts.progress = await sp.style("#progress i", ["background-color"]);
    await setup.stop();
  }
  fs.writeFileSync(path.join(b.outDir, "accent.json"), JSON.stringify(facts, null, 2));
}
