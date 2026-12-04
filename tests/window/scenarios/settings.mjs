// Settings, on its own: opened from the panel's button, its three tabs captured, the native frame
// facts read, then Cancelar. Owned by the Settings screen task. master.mjs runs settingsPart() too.
import fs from "node:fs";
import path from "node:path";
import { stopApp } from "./tray.mjs";

/** Opens Settings from the panel (opening the panel first when it is closed), checks it and cancels it */
export async function settingsPart(b, app, facts) {
  const tray = await app.page("tray.html");
  await tray.waitFor("js:document.getElementById('estado')?.textContent.trim() === 'Card no Discord'");
  let trayWin = await app.windowOf(tray).catch(() => null);
  if (!trayWin || !trayWin.info().visible) {
    await app.togglePanel();
    trayWin = await b.waitUntil("tray panel visible", async () => {
      const w = await app.windowOf(tray).catch(() => null);
      return w && w.info().visible ? w : null;
    });
    await b.sleep(600);
  }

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
}

export default async function settings(b) {
  const facts = {};
  const app = await b.startApp();
  await settingsPart(b, app, facts);
  await stopApp(b, app);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
