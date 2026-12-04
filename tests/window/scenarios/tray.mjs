// The tray panel, on its own: the app starts, the panel opens as an icon click opens it, and the
// panel is checked and captured. Owned by the tray screen task. master.mjs runs trayPart() too.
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

export default async function tray(b) {
  const facts = {};
  const app = await b.startApp();
  await trayPart(b, app, facts);
  await stopApp(b, app);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
