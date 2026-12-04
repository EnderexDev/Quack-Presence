// Does the app's own set_focus press a key on Bruno's session? tao's set_focus (force_window_active,
// tao windows/window.rs) calls SetForegroundWindow and, when that fails, taps Alt with SendInput.
// Any input that reaches the session moves its last input tick (GetLastInputInfo). This opens the
// panel up to 60 times (until 5 quiet opens) and reads the tick right before and 300 ms after each
// open. An open with the tick unchanged put no key into his session (Bruno's own input makes the
// other opens inconclusive, not failed); the foreground seen from the bench
// desktop says whether SetForegroundWindow took (then tao never reaches SendInput).
export default async function focusProbe(b) {
  const app = await b.startApp();
  const tray = await app.page("tray.html");
  await tray.waitFor("#estado");
  const rows = [];
  let trayHwnd = null;
  for (let i = 0; i < 60 && rows.filter((r) => r.quiet && r.opened).length < 5; i++) {
    const before = b.inputState();
    await app.togglePanel();
    await b.sleep(300);
    const after = b.inputState();
    const win = await app.windowOf(tray);
    if (!trayHwnd) trayHwnd = win.hwnd;
    rows.push({
      opened: win.info().visible,
      quiet: after.lastInput === before.lastInput,
      lastInputBefore: before.lastInput, lastInputAfter: after.lastInput,
      foregroundSeenFromBench: after.foreground, isPanel: after.foreground === trayHwnd,
    });
    await app.togglePanel();
    await b.sleep(450);
  }
  b.expect("the panel opened on every toggle", rows.every((r) => r.opened), `${rows.filter((r) => r.opened).length}/${rows.length}`);
  const quiet = rows.filter((r) => r.quiet && r.opened).length;
  const panelForeground = rows.filter((r) => r.isPanel).length;
  b.log(JSON.stringify(rows));
  b.expect("at least one panel open with the session's input tick unchanged", quiet > 0, `${quiet}/${rows.length} quiet, panel foreground on the bench desktop in ${panelForeground}/${rows.length}`);
}
