// tray.mjs as it is, with a trace of what its ensureOpen reacts to: every app.windowOf call
// (found and visible, found and hidden, or threw), every togglePanel, and the focus events the
// tray page saw (tauri://blur is the WindowEvent::Focused(false) that hides the panel). Lines up
// "tray panel was closed (focus lost)" with what really happened. Writes <out>/tray-trace.json.
import fs from "node:fs";
import path from "node:path";
import tray from "./tray.mjs";

export default async function trayTrace(b) {
  const trace = [];
  const t0 = Date.now();
  const mark = (k, d = "") => trace.push({ t: Date.now() - t0, k, d });
  const realLog = b.log;
  b.log = (...a) => {
    mark("log", a.join(" "));
    realLog(...a);
  };
  const realStart = b.startApp;
  let page = null;
  b.startApp = async (opts) => {
    const app = await realStart(opts);
    const realWindowOf = app.windowOf;
    app.windowOf = async (p) => {
      try {
        const w = await realWindowOf(p);
        const vis = w.info().visible;
        mark(vis ? "windowOf-visible" : "windowOf-HIDDEN", String(w.hwnd));
        return w;
      } catch (e) {
        mark("windowOf-THREW", e.message);
        throw e;
      }
    };
    const realToggle = app.togglePanel;
    app.togglePanel = async () => {
      mark("togglePanel");
      return realToggle();
    };
    page = await app.page("tray.html");
    await page.ev(`(async () => {
      window.__trace = [];
      await window.__TAURI__.window.getCurrentWindow().onFocusChanged(({ payload }) => window.__trace.push({ k: payload ? "tauri-focus" : "tauri-blur", t: Date.now() }));
      return true;
    })()`);
    const realStop = app.stop;
    app.stop = async () => {
      const ev = await page.ev("window.__trace").catch(() => []);
      for (const e of ev) trace.push({ t: e.t - t0, k: e.k, d: "" });
      return realStop();
    };
    return app;
  };
  try {
    await tray(b);
  } finally {
    b.startApp = realStart;
    b.log = realLog;
    trace.sort((a, c) => a.t - c.t);
    fs.writeFileSync(path.join(b.outDir, "tray-trace.json"), JSON.stringify(trace, null, 2));
    const count = (k) => trace.filter((x) => x.k === k).length;
    realLog(`TRACE windowOf threw ${count("windowOf-THREW")}, windowOf hidden ${count("windowOf-HIDDEN")}, tauri-blur ${count("tauri-blur")}, tauri-focus ${count("tauri-focus")}, togglePanel ${count("togglePanel")}, ensureOpen reopen lines ${trace.filter((x) => x.k === "log" && x.d.includes("focus lost")).length}`);
  }
}
