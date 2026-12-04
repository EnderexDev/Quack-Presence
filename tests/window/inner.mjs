// The half of the bench that runs on its own Windows desktop (started there by run.mjs through
// wintool launch). Proves where it is, then runs the scenario with the bench API of lib.mjs.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { createBench } from "./lib.mjs";

const ctx = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const result = { ok: false, checks: [], error: null };

try {
  // First: this process is on the bench desktop, and that desktop has no taskbar (so no tray icon)
  const probe = JSON.parse(execFileSync(ctx.wintool, ["probe"], { encoding: "utf8", windowsHide: true }));
  console.log("   desktop probe", JSON.stringify(probe));
  if (probe.desktop !== ctx.desktop || probe.inputDesktop === ctx.desktop || probe.taskbar !== 0) {
    throw new Error(`not on the bench desktop, refusing to start anything: ${JSON.stringify(probe)}`);
  }
  const bench = createBench(ctx);
  result.checks = bench.checks;
  const scenario = (await import(pathToFileURL(ctx.scenario).href)).default;
  try {
    await scenario(bench);
  } finally {
    await bench.stopAll();
  }
  result.ok = bench.checks.length > 0 && bench.checks.every((c) => c.ok);
} catch (e) {
  result.error = e.stack ?? String(e);
  console.log("   SCENARIO ERROR", result.error);
}
console.log("BENCH-RESULT " + JSON.stringify(result));
process.exitCode = result.ok ? 0 : 1;
