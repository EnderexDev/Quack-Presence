// The three facts the title bar redesign was planned from, measured on the windows as they are
// now (written to <out>/facts.json). Since the redesign every window is undecorated: Settings has
// no native title bar or X any more, only the page's strip and the kit's buttons, so 1 and the
// native half of 2 send the messages a native caption would, to the window as it is today.
// Messages go to the bench's own windows only; nothing here is real input.
//   1. What Settings does with WM_SYSCOMMAND SC_CLOSE (the message a native X sends).
//   2. Whether a drag-region double click maximises a window with resizable/maximizable false:
//      the page-side path (the command drag.js calls on a double click) and the native caption one.
//   3. What decorations: false takes away: styles, DWM frame, border, corners, per window.
import fs from "node:fs";
import path from "node:path";

const frameOf = (i) => ({
  rect: i.rect, client: i.client, dwmFrame: i.frame, dpi: i.dpi,
  invisibleBorder: i.frame ? { left: i.frame.x - i.rect.x, right: i.rect.x + i.rect.w - (i.frame.x + i.frame.w), bottom: i.rect.y + i.rect.h - (i.frame.y + i.frame.h) } : null,
  visibleBorderAroundClient: i.frame ? { left: i.client.x - i.frame.x, right: i.frame.x + i.frame.w - (i.client.x + i.client.w), top: i.client.y - i.frame.y, bottom: i.frame.y + i.frame.h - (i.client.y + i.client.h) } : null,
  styles: i.styles, dwm: i.dwm,
});

export default async function facts(b) {
  const out = {};
  const app = await b.startApp();
  const tray = await app.page("tray.html");
  await app.togglePanel();
  const trayWin = await b.waitUntil("panel", async () => { const w = await app.windowOf(tray).catch(() => null); return w && w.info().visible ? w : null; });
  await b.sleep(500);
  out.trayPanel = { conf: "decorations false, shadow false, transparent", ...frameOf(trayWin.info()) };

  await tray.click("#settings");
  const settings = await app.page("settings.html");
  await settings.waitFor(".tabs button");
  let setWin = await b.waitUntil("settings", async () => { const w = await app.windowOf(settings).catch(() => null); return w && w.info().visible ? w : null; });
  const si = setWin.info();
  out.settings = { conf: "decorations false, resizable false, maximizable false", ...frameOf(si) };

  // Fact 2, native caption: a caption double click sent to the top band of Settings (no native title bar now)
  const captionY = Math.round((si.client.y - si.rect.y) / 2);
  setWin.captionDoubleClick(si.rect.w / 2, captionY);
  await b.sleep(400);
  out.fact2 = { settingsCaptionDoubleClick: { maximizedAfter: setWin.info().maximized, maximizeBox: si.styles.maximizeBox } };
  // Fact 2, page path: the command drag.js sends on a double click (detail 2) over data-tauri-drag-region
  out.fact2.settingsToggleMaximizeCommand = await settings.ev(`window.__TAURI__.core.invoke("plugin:window|internal_toggle_maximize").then(() => "ok", (e) => "error: " + e)`);
  await b.sleep(400);
  out.fact2.settingsToggleMaximizeCommand += `, maximized after: ${setWin.info().maximized}`;
  b.expect("Settings does not maximise on a caption double click or the drag-region command", !setWin.info().maximized);

  // Fact 1: the message of a native X (the page's own Fechar is checked in settings.mjs)
  setWin.sysClose();
  await b.sleep(800);
  out.fact1 = { windowAfterNativeX: setWin.exists() ? setWin.info() : "destroyed", pageAfter: (await app.hasPage("settings.html")) ? "still loaded" : "gone", appAlive: app.alive };
  b.expect("native X: Settings window destroyed, app alive", !setWin.exists() && app.alive);
  // Opened again after the X: a fresh window (show_settings_window builds a new one)
  await app.togglePanel();
  await b.waitUntil("panel again", async () => trayWin.info().visible);
  await tray.click("#settings");
  const again = await app.page("settings.html");
  await again.waitFor(".tabs button.on[data-tab=\"0\"]");
  const setWin2 = await b.waitUntil("settings again", async () => { const w = await app.windowOf(again).catch(() => null); return w && w.info().visible ? w : null; });
  out.fact1.reopened = { newHwnd: setWin2.hwnd !== setWin.hwnd, firstTab: await again.text(".tabs button.on") };
  b.expect("Settings opens again after the native X", setWin2.info().visible);
  await again.clickText("Cancelar");
  await b.waitUntil("settings gone", async () => !setWin2.exists());

  // The installer: decorations false with the default shadow
  const setup = await b.startInstaller();
  const sp = await setup.page("setup.html");
  await sp.waitFor("#close");
  const spWin = await b.waitUntil("installer", async () => { const w = await setup.windowOf(sp).catch(() => null); return w && w.info().visible ? w : null; });
  out.installer = { conf: "decorations false, shadow default (true), resizable false, maximizable false", ...frameOf(spWin.info()) };
  out.fact2.installerToggleMaximizeCommand = await sp.ev(`window.__TAURI__.core.invoke("plugin:window|internal_toggle_maximize").then(() => "ok", (e) => "error: " + e)`);
  await b.sleep(400);
  out.fact2.installerToggleMaximizeCommand += `, maximized after: ${spWin.info().maximized}`;
  b.expect("installer does not maximise on the drag-region double-click command", !spWin.info().maximized);
  // The native path too, on the undecorated non-resizable window (the same shape as Settings)
  spWin.captionDoubleClick(spWin.info().rect.w / 2, 12);
  await b.sleep(400);
  out.fact2.installerCaptionDoubleClick = { maximizedAfter: spWin.info().maximized, maximizeBox: spWin.info().styles.maximizeBox };
  b.expect("installer does not maximise on a native caption double click", !spWin.info().maximized);
  out.installer.hit = { bar: spWin.hit(spWin.info().rect.w / 2, 12), edge: spWin.hit(1, 200) };
  await sp.click("#close");
  await Promise.race([setup.exited, b.sleep(10000)]);
  b.expect("installer closed", !setup.alive);

  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(out, null, 2));
  b.log(JSON.stringify(out.fact1), JSON.stringify(out.fact2));
}
