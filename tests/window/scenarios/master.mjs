// Today's three screens, end to end: the tray panel, Settings and its three tabs, Cancelar, the
// installer and its close button. Also records what the redesign needs to know about each window
// (styles, DWM attributes, hit-test answers), into <out>/facts.json.
import fs from "node:fs";
import path from "node:path";

export default async function master(b) {
  const facts = {};

  // ---------- the tray panel ----------
  const app = await b.startApp();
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

  // ---------- Settings from the panel's button ----------
  await tray.click("#settings");
  const settings = await app.page("settings.html");
  await settings.waitFor(".tabs button");
  const setWin = await b.waitUntil("settings visible", async () => {
    const w = await app.windowOf(settings).catch(() => null);
    return w && w.info().visible ? w : null;
  });
  b.expect("panel hides when Settings opens", !trayWin.info().visible);
  const setInfo = setWin.info();
  facts.settings = setInfo;
  b.expect("Settings is open, not maximised or minimised", setInfo.visible && !setInfo.maximized && !setInfo.minimized, setInfo.rect);
  b.expect("Settings client is 480x700 logical", setInfo.client.w === Math.round(480 * setInfo.dpi / 96) && setInfo.client.h === Math.round(700 * setInfo.dpi / 96), setInfo.client);
  const names = ["card", "comportamento", "projetos"];
  for (let i = 0; i < 3; i++) {
    if (i > 0) await settings.click(`.tabs button[data-tab="${i}"]`);
    await settings.waitFor(`.tabs button.on[data-tab="${i}"]`);
    await b.sleep(250);
    await settings.shot(`2-settings-${i + 1}-${names[i]}`);
    setWin.print(`2-settings-${i + 1}-${names[i]}.window`);
  }
  // Where Windows says the mouse would be: the native caption today, the page below it
  const cx = Math.round(setInfo.rect.w / 2);
  const captionY = Math.round((setInfo.client.y - setInfo.rect.y) / 2);
  facts.settingsHit = {
    caption: setWin.hit(cx, captionY),
    client: setWin.hit(cx, setInfo.client.y - setInfo.rect.y + 200),
    closeButton: setWin.hit(setInfo.rect.w - Math.round(23 * setInfo.dpi / 96), captionY),
    bottomEdge: setWin.hit(cx, setInfo.rect.h - 2),
  };
  b.expect("Settings: the native caption answers HTCAPTION", facts.settingsHit.caption.name === "caption", facts.settingsHit.caption);
  b.expect("Settings: the page answers HTCLIENT", facts.settingsHit.client.name === "client", facts.settingsHit.client);
  b.expect("Settings: the native X answers HTCLOSE", facts.settingsHit.closeButton.name === "close", facts.settingsHit.closeButton);
  facts.settingsFooter = await settings.style(".foot", ["background-color", "border-top-width", "padding"]);

  // Cancelar destroys the window (hide_window)
  await settings.clickText("Cancelar");
  await b.waitUntil("settings window gone", async () => !setWin.exists() && !(await app.hasPage("settings.html")));
  b.expect("Cancelar closes Settings: window destroyed and page gone", !setWin.exists());
  b.expect("app still running after Cancelar", app.alive);

  // ---------- the installer ----------
  const setup = await b.startInstaller();
  const sp = await setup.page("setup.html");
  await sp.waitFor("js:document.getElementById('line')?.textContent.trim() !== 'Carregando...'");
  const spWin = await b.waitUntil("installer visible", async () => {
    const w = await setup.windowOf(sp).catch(() => null);
    return w && w.info().visible ? w : null;
  });
  const spInfo = spWin.info();
  facts.setup = spInfo;
  b.expect("installer window open", spInfo.visible, spInfo.rect);
  facts.setupDrag = { bar: await sp.dragRegion(".setup-bar"), close: await sp.dragRegion("#close") };
  facts.setupHit = { bar: spWin.hit(Math.round(spInfo.rect.w / 2), 10), topEdge: spWin.hit(Math.round(spInfo.rect.w / 2), 1) };
  await sp.shot("3-installer");
  spWin.print("3-installer.window");
  await sp.click("#close");
  const code = await Promise.race([setup.exited, b.sleep(10000).then(() => "timeout")]);
  b.expect("installer's close button ends its process", code !== "timeout", `exit ${code}`);

  const stopped = await app.stop();
  b.expect("tray app exits on its own when its stdin closes", !stopped.killed, `exit ${stopped.code}`);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
