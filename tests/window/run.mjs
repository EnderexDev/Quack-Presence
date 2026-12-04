// Window bench for Quack Presence: runs the real exe, drives its pages and captures its windows,
// on a Windows desktop of its own, so nothing ever shows on Bruno's screen or takes his focus.
//
// RUN (after `cargo build --release` in app/src-tauri):
//   node tests/window/run.mjs [--out <folder>] [--scenario <file.mjs>] [--exe <exe>] [--keep]
//   --out       where captures and report.json go (default: %TEMP%\qp-bench\out-<time>)
//   --scenario  default tests/window/scenarios/master.mjs
//   --exe       default app/src-tauri/target/release/quack-presence-tray.exe
//   --keep      keep the run folder (%TEMP%\qp-bench\run-<time>: logs, the fake --dir, WebView2 data)
//   --timeout   seconds before the whole run is killed (default 180). If run.mjs itself dies,
//               wintool sees it within 100 ms and kills every bench process too.
// Exit code 0 only when every check passed, the desktop monitor is clean and Bruno's installed
// copy is untouched. Takes about 30 s.
//
// HOW IT WORKS
//   run.mjs (Bruno's desktop) compiles wintool.cs once, copies the exe to the run folder (plus an
//   installer copy with a fake 16-byte QPSETUP1 trailer), then `wintool launch` creates a desktop
//   (CreateDesktop) and a kill-on-close job and starts inner.mjs there. While it runs, wintool
//   samples Bruno's desktop every 100 ms: the foreground window's process, the cursor, the last
//   input tick, and any window of a job process on his desktop. inner.mjs proves it is on the
//   bench desktop (no taskbar there), then runs the scenario with the API of lib.mjs. The app
//   gets --dir <run>\dir, its own WebView2 folder, TEMP inside the run folder, a DevTools port, no
//   node on PATH and QP_BENCH=1; lib.mjs plays presence.mjs (stdin held, a fake status file,
//   "config" lines applied to the run's config.json only).
//   QP_BENCH=1 enables one command, bench_toggle_panel (main.rs): it opens the tray panel as the
//   icon click does, since the bench desktop has no tray. Without QP_BENCH the command refuses.
//
// ADD A SCENARIO: a file in tests/window/scenarios/ exporting `default async (b) => {}`. b has:
//   b.startApp({ status })  the tray app; status fields override the fake presence.status.json
//                           ({ args: ["--settings"] } opens Settings on start; { feed: false } gives
//                           it what try-new-exe.ps1 does: stdin held, no status file, stdout dropped)
//   b.startInstaller()      the installer copy (setup.html)
//     proc.page("tray.html") a page by URL piece, waits for it; proc.hasPage(match)
//     proc.togglePanel()     opens or closes the tray panel; proc.windows() every native window
//     proc.windowOf(page)    the native window of a page; proc.exited (promise); proc.alive
//     proc.webviewArgs       what WebView2's browser process got (port, --disable-gpu)
//   page.waitFor(sel | "js:expr"), page.exists, page.text, page.style(sel, ["prop"]), page.ev(js)
//   page.click(sel), page.clickText("Cancelar"), page.key("Escape"), page.dragRegion(sel)
//   page.shot(name)          Chromium's capture to <out>/<name>.png, checked not blank
//   page.fake(cmd, handler)  answers a command at the wire instead of the app (blocked ones too):
//                            handler(args) -> { ok: value } | { error: text }, or a promise of one;
//                            page.fakeCalls, page.fakeStats, page.reload(), page.guardHolds(),
//                            page.consoleWarnings (see setup-flow.mjs)
//   win.info()               rect, client, visible, minimized, maximized, styles, DWM attributes.
//                            styles.caption is true on undecorated Tauri windows too (tao keeps
//                            WS_CAPTION and hides the frame): tell decorations apart by client vs
//                            frame (the 38 px native title bar) or by win.hit() on the top band.
//   b.inputState()           the session's last input tick (read only), see focus-probe.mjs
//   win.hit(x, y)            WM_NCHITTEST in window pixels, by message: { code, name }
//   win.print(name)          PrintWindow flag 2 to <out>/<name>.png; win.exists()
//   win.sysClose()           what the native X does (WM_SYSCOMMAND SC_CLOSE, a message)
//   win.captionDoubleClick(x, y)  a native caption double click (WM_NCLBUTTONDBLCLK, a message)
//   b.expect(name, ok, detail) a check (fails the run, the scenario goes on); b.waitUntil; b.sleep
//   b.tool(cmd, ...args)     a wintool command (blocks node); b.toolAsync the same without blocking
// Scenarios today: tray.mjs, settings.mjs and setup.mjs (one screen each, owned by that screen's
// work), master.mjs (the three whole, one after the other, each starting and stopping its own app;
// run by default), controls.mjs (the window
// buttons of common.js mounted in Settings: icons, close callback, red hover, minimise), facts.mjs (frame, X and
// maximise facts for the title bar redesign, into <out>/facts.json), focus-probe.mjs (proof that
// the app's set_focus, which taps Alt by SendInput when SetForegroundWindow fails, puts no key
// into Bruno's session from the bench desktop), drag-lag.mjs (a stand-in for a title bar drag: the
// window moved by SetWindowPos steps and each step timed on its thread, Settings with and without the
// fake feed and the installer; what it does not stand for is in its header), setup-flow.mjs (the
// installer's real state machine, every installer command faked at the wire: ready, Trocar,
// toggles, installing, failure, Tentar de novo, done, Abrir, Fechar).
// Limits: PrintWindow draws neither the DWM shadow nor the Windows 11 rounded corners (transparent
// corners come out black); read them from win.info().dwm and the docs, or look on a real screen.
// The page guard holds for pages this bench connected to, on Tauri's ipc.localhost path.
// A child branched before the commit that added bench_toggle_panel to main.rs cannot open the panel.
//
// WHAT IT MUST NEVER DO (Bruno uses this PC while it runs; a test once clicked his video)
//   - No real input: no SendInput, mouse_event, keybd_event, SetCursorPos, no UI automation.
//     Clicks and keys go to the page through DevTools Input, or as DOM clicks. A press on a
//     data-tauri-drag-region would start a native move loop on the real mouse: click() refuses it.
//   - No foreground: no SetForegroundWindow, nothing on his desktop. Everything starts inside
//     `wintool launch`; never start the app any other way.
//   - His installed copy (%LOCALAPPDATA%\Quack Presence, its config.json, the Run key, its
//     WebView2 folder, his Discord card) is never closed, killed or written. Kill only PIDs this
//     bench started (the job does it). Never run presence.mjs: the fake feed plays it.
//   - Connected pages cannot reach open_file, quit, reconnect, set_startup, update_now, check_update_now,
//     setup_install, setup_pick_folder or setup_launch (lib.mjs wraps the Tauri invoke), and
//     click() refuses Instalar, Trocar, Abrir, Sair, Reconectar, Atualizar, Verificar. Do not
//     work around either: each one writes outside the run folder or opens a window on his desktop.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HERE = import.meta.dirname;
const REPO = path.resolve(HERE, "../..");
const fail = (msg) => {
  console.error("bench: " + msg);
  process.exit(2);
};
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  if (i < 0) return fallback;
  const value = process.argv[i + 1];
  if (value === undefined || value.startsWith("--")) fail(`${name} needs a value`);
  return value;
};
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const ROOT = path.join(os.tmpdir(), "qp-bench");
const exe = path.resolve(arg("--exe", path.join(REPO, "app/src-tauri/target/release/quack-presence-tray.exe")));
const outDir = path.resolve(arg("--out", path.join(ROOT, `out-${stamp}`)));
const scenario = path.resolve(arg("--scenario", path.join(HERE, "scenarios/master.mjs")));
const keep = process.argv.includes("--keep");
const timeoutS = Number(arg("--timeout", 180));
if (!Number.isFinite(timeoutS) || timeoutS <= 0) fail("--timeout takes a number of seconds above 0");
const runDir = path.join(ROOT, `run-${stamp}-${process.pid}`);
const desktop = `qp-bench-${process.pid}`;
if (!fs.existsSync(exe)) fail(`no exe at ${exe}: run cargo build --release in app/src-tauri first`);
if (!fs.existsSync(scenario)) fail(`no scenario at ${scenario}`);

// ---------- Bruno's copy, read before and after ----------

function hisCopy() {
  const ps = `
    $p = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'Quack Presence.exe' -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*presence.mjs*') } |
      ForEach-Object { @{ pid = $_.ProcessId; start = $_.CreationDate.ToString('o'); cmd = $_.CommandLine } }
    $cfg = Join-Path $env:LOCALAPPDATA 'Quack Presence\\config.json'
    $hash = if (Test-Path $cfg) { (Get-FileHash $cfg -Algorithm SHA256).Hash } else { $null }
    $run = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Quack Presence' -ErrorAction SilentlyContinue).'Quack Presence'
    $ap = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run' -Name 'Quack Presence' -ErrorAction SilentlyContinue).'Quack Presence'
    @{ processes = @($p); configSha256 = $hash; runKey = $run; approved = if ($ap) { [Convert]::ToBase64String($ap) } else { $null } } | ConvertTo-Json -Depth 4 -Compress`;
  const out = execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { encoding: "utf8", windowsHide: true });
  const v = JSON.parse(out);
  v.processes = (v.processes ?? []).sort((a, b) => a.pid - b.pid);
  return v;
}

// ---------- wintool, compiled once per source version ----------

function wintoolExe() {
  const src = path.join(HERE, "wintool.cs");
  const hash = crypto.createHash("sha256").update(fs.readFileSync(src)).digest("hex").slice(0, 12);
  const dest = path.join(ROOT, "cache", `wintool-${hash}.exe`);
  if (fs.existsSync(dest)) return dest;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const csc = path.join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  // To a name of its own, then renamed: two benches compiling at once never run a half-written exe
  const tmp = `${dest}.${process.pid}.exe`;
  execFileSync(csc, ["-nologo", "-target:exe", "-platform:x64", `-out:${tmp}`, "-r:System.Drawing.dll", "-r:System.Management.dll", "-r:System.Web.Extensions.dll", src], { stdio: "inherit", windowsHide: true });
  try {
    fs.renameSync(tmp, dest);
  } catch {
    // The other bench won the rename: its copy is the same source
    fs.rmSync(tmp, { force: true });
  }
  return dest;
}

// ---------- the run folder ----------

function prepare() {
  const bin = path.join(runDir, "bin");
  const dir = path.join(runDir, "dir");
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });
  const appExe = path.join(bin, "qp-bench.exe");
  const setupExe = path.join(bin, "qp-bench-setup.exe");
  fs.copyFileSync(exe, appExe);
  // The installer: the exe, 4 bytes standing for the NSIS, their length and the magic (setup.rs trailer())
  const len = Buffer.alloc(8);
  len.writeBigUInt64LE(4n);
  fs.writeFileSync(setupExe, Buffer.concat([fs.readFileSync(exe), Buffer.from("NSIS"), len, Buffer.from("QPSETUP1")]));
  fs.copyFileSync(path.join(REPO, "config.json"), path.join(dir, "config.json"));

  // Without --dir, or with a broken trailer, the exe is the launcher: it looks for presence.mjs in
  // five folders above itself and starts node. Neither may find one, and the exe's folder is not --dir.
  let up = bin;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(up, "presence.mjs"))) fail(`presence.mjs found at ${up}: the copy could start a real presence.mjs`);
    up = path.dirname(up);
  }
  if (path.resolve(bin).toLowerCase() === path.resolve(dir).toLowerCase()) fail("exe folder equals --dir");
  return { appExe, setupExe };
}

// ---------- run ----------

const before = hisCopy();
console.log(`bench: his copy before: ${before.processes.map((p) => `${p.pid}@${p.start}`).join(", ") || "not running"}; config ${before.configSha256?.slice(0, 12) ?? "none"}`);
const wintool = wintoolExe();
const { appExe, setupExe } = prepare();
const ctxFile = path.join(runDir, "ctx.json");
fs.writeFileSync(ctxFile, JSON.stringify({ wintool, runDir, outDir, appExe, setupExe, scenario, desktop }, null, 2));
console.log(`bench: desktop ${desktop}, run ${runDir}, out ${outDir}`);

const monitorFile = path.join(outDir, "monitor.jsonl");
const child = spawn(wintool, ["launch", desktop, monitorFile, process.execPath, path.join(HERE, "inner.mjs"), ctxFile], {
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
  // wintool kills the whole job if this process dies first
  env: { ...process.env, QP_BENCH_CALLER: String(process.pid) },
});
// The deadline: killing wintool closes the job handle, and the job's kill-on-close ends every process in it
const deadline = setTimeout(() => {
  console.error(`bench: no result after ${timeoutS} s, killing the run`);
  child.kill();
}, timeoutS * 1000);
let text = "";
child.stdout.on("data", (d) => {
  text += d;
  let i;
  while ((i = text.indexOf("\n")) >= 0) {
    const line = text.slice(0, i).replace(/\r$/, "");
    text = text.slice(i + 1);
    lines.push(line);
    if (!line.startsWith("BENCH-RESULT ") && !line.startsWith('{"verdict"')) console.log(line);
  }
});
const lines = [];
child.stderr.on("data", (d) => process.stderr.write(d));
const code = await new Promise((r) => child.on("exit", r));
clearTimeout(deadline);
if (text.trim()) lines.push(text.trim());

const resultLine = lines.find((l) => l.startsWith("BENCH-RESULT "));
const result = resultLine ? JSON.parse(resultLine.slice(13)) : { ok: false, error: "no result from the scenario", checks: [] };
const verdictLine = [...lines].reverse().find((l) => l.startsWith('{"verdict"'));
const verdict = verdictLine ? JSON.parse(verdictLine) : { verdict: "FAILED", error: `wintool exited ${code} with no verdict` };

const after = hisCopy();
const same = JSON.stringify(before) === JSON.stringify(after);
const report = { scenario, exe, outDir, runDir, result, desktopMonitor: verdict, hisCopy: { before, after, untouched: same } };
fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));

const passed = result.checks.filter((c) => c.ok).length;
console.log("");
console.log(`bench: scenario ${result.ok ? "PASSED" : "FAILED"} (${passed}/${result.checks.length} checks)${result.error ? `: ${result.error.split("\n")[0]}` : ""}`);
console.log(`bench: desktop monitor ${verdict.verdict}: ${verdict.samples} samples, foreground of a bench process ${verdict.foregroundWasMine}, bench windows on his desktop ${verdict.myWindowsOnYourDesktop}, cursor moved with no input ${verdict.cursorMovedWithoutInput}, bench processes left ${verdict.aliveAfter} (killed by the job: ${verdict.killedByJob})`);
console.log(`bench: his copy ${same ? "untouched" : "CHANGED"}: ${after.processes.map((p) => `${p.pid}@${p.start}`).join(", ") || "not running"}; config ${after.configSha256?.slice(0, 12) ?? "none"}`);
console.log(`bench: report ${path.join(outDir, "report.json")}`);
if (!keep) {
  try {
    fs.rmSync(runDir, { recursive: true, force: true });
  } catch (e) {
    console.log(`bench: run folder not removed (${e.code}): ${runDir}`);
  }
}
process.exit(result.ok && verdict.verdict === "clean" && same ? 0 : 1);
