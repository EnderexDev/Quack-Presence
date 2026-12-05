// Proof, on the bench desktop, of tests/window/try-new-exe.ps1 (the command for a test by hand):
// it runs the script as written, with the bench's exe copy and a root inside the run folder, and
// only looks (no page is driven, nothing clicked: this process has no IPC guard). Checks: the copy
// starts and stays up with no presence.mjs, its Settings window shows (852 x 588 logical, no
// Windows frame), its WebView2 data folder is under the root, it starts no node, Enter closes it,
// and the script reports the Run key unchanged (TRY_CLOSE=kill: the window closed instead). run.mjs then checks the installed copy untouched.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export default async function tryProof(b) {
  const script = path.resolve(import.meta.dirname, "..", "try-new-exe.ps1");
  const exe = path.join(b.runDir, "bin", "qp-bench.exe");
  const root = path.join(b.runDir, "try");
  const ps = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Exe", exe, "-Root", root], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const out = [];
  ps.stdout.on("data", (d) => out.push(...String(d).split(/\r?\n/).filter(Boolean)));
  ps.stderr.on("data", (d) => out.push("ERR " + String(d).trim()));
  const psExit = new Promise((r) => ps.on("exit", r));
  try {
    const pidLine = await b.waitUntil("qp-try pid line", () => out.find((l) => l.startsWith("qp-try: pid ")), 15000);
    const pid = Number(pidLine.match(/pid (\d+)/)[1]);
    b.log(pidLine);

    const settings = await b.waitUntil("a visible Settings window of the copy", () => {
      const w = b.tool("list", pid).filter((x) => x.visible && x.class !== "IME" && x.class !== "MSCTFIME UI");
      return w.find((x) => x.rect.w > 600) ?? null;
    }, 30000);
    const info = b.tool("info", settings.hwnd);
    const scale = info.dpi / 96;
    b.expect("Settings shows on start (--settings)", info.visible, `${info.rect.w}x${info.rect.h} at ${info.dpi} dpi, title ${settings.title}`);
    // The client starting at the window's top (a native caption would put it about 38 px lower) is
    // what proves no Windows frame; the client size alone would pass with one
    b.expect("Settings is 852 x 588 logical with no Windows frame", Math.abs(info.client.w - 852 * scale) <= 2 && Math.abs(info.client.h - 588 * scale) <= 2 && info.client.y - info.rect.y <= 8 * scale, JSON.stringify({ rect: info.rect, client: info.client, clientTop: info.client.y - info.rect.y }));
    const r = b.tool("print", settings.hwnd, path.join(b.outDir, "try-settings.png"), 2);
    b.expect("Settings capture not blank", r.ok && r.colours > 4, `${r.colours} colours`);

    await b.sleep(3000);
    const procs = b.tool("procs", pid);
    const webviews = procs.filter((p) => /msedgewebview2/i.test(p.name));
    const udfs = [...new Set(webviews.map((p) => (p.cmd.match(/--user-data-dir="?([^"]+?)"?(\s|$)/) ?? [])[1]).filter(Boolean))];
    b.expect("WebView2 data folder is the root's, never %LOCALAPPDATA%", udfs.length > 0 && udfs.every((u) => path.resolve(u).toLowerCase().startsWith(path.resolve(root).toLowerCase())), udfs.join(" | "));
    b.expect("the copy starts no node (no presence.mjs)", !procs.some((p) => /^node/i.test(p.name)), procs.map((p) => p.name).join(", "));
    b.expect("the copy is still up after 3 s with no presence.mjs", b.tool("list", pid).length > 0);
    b.expect("its config.json is the root's copy", fs.existsSync(path.join(root, "dir", "config.json")));

    // TRY_CLOSE=kill: the PowerShell window closed instead of Enter (its process killed, the pipe closes)
    if (process.env.TRY_CLOSE === "kill") {
      ps.kill();
      const gone = await b.waitUntil("copy gone after the script died", () => { try { return b.tool("list", pid).length === 0; } catch { return true; } }, 10000).then(() => true, () => false);
      b.expect("closing the script's window ends the copy within 10 s", gone);
      return;
    }
    ps.stdin.write("\n");
    const code = await Promise.race([psExit, b.sleep(15000).then(() => "timeout")]);
    b.log(out.join("\n   "));
    b.expect("Enter closes the copy and the script ends", code === 0, `exit ${code}`);
    b.expect("the copy exited on its own (stdin closed), not killed", out.some((l) => /saiu com 0/.test(l)) && !out.some((l) => /encerrando/.test(l)), out.at(-1));
    b.expect("the script reports the Run key unchanged", out.some((l) => /chave Run igual/.test(l)), out.at(-1));
    b.expect("no copy process left", (() => { try { return b.tool("list", pid).length === 0; } catch { return true; } })());
  } finally {
    if (ps.exitCode === null) ps.kill();
  }
}
