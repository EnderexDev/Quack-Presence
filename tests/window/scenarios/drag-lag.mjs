// A stand-in for dragging a window by its title bar, with no mouse (the bench refuses a press on a
// drag region, and must). Tauri's drag.js calls start_dragging, and tao posts WM_NCLBUTTONDOWN with
// HTCAPTION to the window (tao 0.37.1, platform_impl/windows/window.rs, handle_os_dragging): from
// there it is Windows' own move loop, which moves the window by SetWindowPos on the window's thread
// for each mouse step. wintool movebench does the same SetWindowPos steps, one every DRAG_EVERY ms
// (8 = a 125 Hz mouse), and times each step on that thread: the call (WM_WINDOWPOSCHANGING,
// WM_WINDOWPOSCHANGED, WM_MOVE handled) plus a WM_NULL round trip right after it (whatever the move
// left queued there), and every 4th step a round trip to the WebView2's own child windows (its
// browser process). A slow step here is a window that follows the mouse late.
// It does NOT stand for: the mouse's way into the loop (WM_NCLBUTTONDOWN, capture, DragDetect), what
// DWM presents (a desktop that is not the input desktop is never presented, so present and repaint
// cost on the screen are invisible here), or the GPU and compositor of a real desktop.
//
// Cases: Settings with the bench's fake feed, Settings with no feed at all (stdin held, nothing
// else: tests/window/try-new-exe.ps1), the installer window. Each pass is plain, then between
// WM_ENTERSIZEMOVE and WM_EXITSIZEMOVE as the move loop sends them. The page's own work during the
// pass comes from DevTools Performance.getMetrics (script, layout, style, task time), not from a
// counter in the page. Numbers to <out>/drag-lag.json.
//   DRAG_CASES=feed,nofeed,setup  DRAG_ROUNDS=3  DRAG_SECONDS=10  DRAG_EVERY=8  DRAG_LIMIT_P90=(ms; unset: report only)
// Measured 04/12/26, 3 rounds of 10 s: every case alike, the new Settings (master d568559), the old
// one with the Windows frame (ed18b27), with or without the feed, and the installer: a step's p50
// 2.8 to 4.2 ms, p90 5.7 to 9 ms, about 120 of the 125 steps a second, and the spread between rounds
// of one case as wide as between cases. No red line is set: none of these told the cases apart.
import fs from "node:fs";
import path from "node:path";

const CASES = (process.env.DRAG_CASES ?? "feed,nofeed,setup").split(",");
const ROUNDS = Number(process.env.DRAG_ROUNDS ?? 3);
const EVERY = Number(process.env.DRAG_EVERY ?? 8);
const STEPS = Math.round((Number(process.env.DRAG_SECONDS ?? 10) * 1000) / EVERY);
const LIMIT_P90 = process.env.DRAG_LIMIT_P90 ? Number(process.env.DRAG_LIMIT_P90) : null;

const metrics = async (page) => {
  const r = await page.send("Performance.getMetrics");
  return Object.fromEntries(r.metrics.map((m) => [m.name, m.value]));
};
const DELTA = ["TaskDuration", "ScriptDuration", "LayoutDuration", "RecalcStyleDuration", "LayoutCount", "RecalcStyleCount", "Nodes"];

export default async function dragLag(b) {
  const results = [];

  async function measure(name, round, proc, page, win) {
    const info = win.info();
    // Frames in one second at rest: 0 means Chromium sees the window as occluded and paints nothing,
    // so a repaint per move step could not show up in this pass
    const state = await page.ev(`new Promise((done) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else done({ focus: document.hasFocus(), visibility: document.visibilityState, framesPerSecond: n, paused: document.body.classList.contains("paused"), pill: document.querySelector("#pill")?.textContent.trim() ?? null }); }; requestAnimationFrame(f); setTimeout(() => done({ focus: document.hasFocus(), visibility: document.visibilityState, framesPerSecond: n, timeout: true }), 1500); })`);
    b.log(`${name} r${round}: ${info.rect.w}x${info.rect.h} at ${info.dpi} dpi, client top ${info.client.y - info.rect.y}, gpu off ${proc.webviewArgs.disableGpu}, page ${JSON.stringify(state)}`);
    await page.send("Performance.enable", { timeDomain: "threadTicks" }).catch(() => page.send("Performance.enable"));
    for (const sizeMove of [0, 1]) {
      await b.sleep(600);
      const m0 = await metrics(page);
      const r = await b.toolAsync("movebench", win.hwnd, STEPS, EVERY, sizeMove, proc.pid);
      const m1 = await metrics(page);
      r.page = Object.fromEntries(DELTA.map((k) => [k, k.endsWith("Duration") ? Math.round((m1[k] - m0[k]) * 1000) : m1[k] - m0[k]]));
      Object.assign(r, { case: name, round, sizeMove: Boolean(sizeMove), disableGpu: proc.webviewArgs.disableGpu, state });
      results.push(r);
      const key = `${name}${sizeMove ? "+sizemove" : ""} r${round}`;
      b.log(`${key}: step p50 ${r.step.p50} p90 ${r.step.p90} p99 ${r.step.p99} max ${r.step.max} ms, over 16 ms ${r.step.over16ms}/${r.steps} at ${JSON.stringify(r.slowSteps.slice(0, 12))}; call p50 ${r.setWindowPos.p50} after p50 ${r.pingAfterMove.p50}; idle ping p50 ${r.idlePing.p50} max ${r.idlePing.max}; webview ping idle p50 ${r.webviewIdlePing?.p50} moving p50 ${r.webviewPingDuringMove?.p50} max ${r.webviewPingDuringMove?.max}; ${r.stepsPerSecond} steps/s`);
      b.log(`${key}: CPU ${r.cpuMsTotal} ms (${r.cpuPercentOfOneCore}% of a core) ${JSON.stringify(r.cpuMs)}; page ms ${JSON.stringify(r.page)}`);
      b.expect(`${key}: the window came back to where it was`, r.backAt[0] === r.startAt[0] && r.backAt[1] === r.startAt[1], `${r.startAt} -> ${r.backAt}`);
      if (LIMIT_P90 !== null) b.expect(`${key}: a move step's p90 at or under ${LIMIT_P90} ms`, r.step.p90 <= LIMIT_P90, `p90 ${r.step.p90} ms`);
    }
  }

  async function settingsCase(name, feed, round) {
    const app = await b.startApp({ args: ["--settings"], feed });
    const page = await app.page("settings.html", 30000);
    await page.waitFor(".tabs button", 15000);
    const win = await b.waitUntil("settings visible", async () => {
      const w = await app.windowOf(page).catch(() => null);
      return w && w.info().visible ? w : null;
    }, 15000);
    b.expect(`${name} r${round}: WebView2 runs with --disable-gpu`, app.webviewArgs.disableGpu, JSON.stringify(app.webviewArgs));
    // The state the window shows: the fake card, or "não está respondendo" with no feed
    await b.sleep(2500);
    await measure(name, round, app, page, win);
    await app.stop();
  }

  for (let round = 1; round <= ROUNDS; round++) {
    for (const c of CASES) {
      if (c === "feed") await settingsCase("settings-feed", true, round);
      else if (c === "nofeed") await settingsCase("settings-nofeed", false, round);
      else if (c === "setup") {
        const setup = await b.startInstaller();
        const page = await setup.page("setup.html", 30000);
        await b.sleep(1500);
        const win = await b.waitUntil("setup visible", async () => {
          const w = await setup.windowOf(page).catch(() => null);
          return w && w.info().visible ? w : null;
        }, 15000);
        await measure("setup", round, setup, page, win);
        await setup.stop();
      } else throw new Error(`unknown case ${c}`);
    }
  }
  fs.writeFileSync(path.join(b.outDir, "drag-lag.json"), JSON.stringify(results, null, 2));
}
