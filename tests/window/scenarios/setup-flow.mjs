// The installer's real state machine: the real setup.html and setup.js, with every installer
// command answered at the wire by this scenario (page.fake in lib.mjs) and none reaching setup.rs.
// setup.mjs only reaches "Falta o Node.js" for real and draws the other states as layouts; this
// one walks them through the page's own code: ready, Trocar, the toggles, installing, a failure,
// Tentar de novo, done, Abrir, and a second run that fails and leaves by Fechar.
//
// How the fake stands in for a machine with Node: the installer starts as the bench always starts
// it (no node on PATH, so the real setup_info says "Falta o Node.js"; checked first, as the proof
// that node is still missing for setup.rs), then fakes are set and the page is reloaded, so its
// module runs again and its setup_info gets the fake's answer. A real setup_install could not get
// past setup.rs's node check here anyway (it returns before stop_running), but the proof does not
// lean on that: every setup_install request the page made is counted at the wire and answered by
// the fake, the wall still answers a blocked command after the run (Tauri still on ipc.localhost,
// never on the postMessage path the guard cannot see), the fake answers carry strings the real
// Rust cannot produce, and nothing is written in the folders the page was given.
//
// Not covered: Alt+F4 while installing (CloseRequested reads setup.rs's INSTALLING, which only a
// real install sets), the real NSIS, the real folder dialog, the real launch.
import fs from "node:fs";
import path from "node:path";

const VERSION = "1.3.0-bancada";
const FAIL_TEXT = "bancada: falha falsa do NSIS, código 2 (não veio do setup.rs)";
const LOADED = "js:(() => { const t = document.getElementById('line')?.textContent.trim(); return Boolean(t) && t !== 'Carregando...'; })()";

/** Each element as the player sees it: shown (computed display), text, disabled, classes */
const state = (sp) =>
  sp.ev(`(() => {
    const el = (id) => document.getElementById(id);
    const shown = (e) => Boolean(e) && getComputedStyle(e).display !== "none";
    const min = document.querySelector(".setup-bar .window-controls button[aria-label=Minimizar]");
    const check = getComputedStyle(document.querySelector(".setup-logo"), "::after");
    return {
      line: el("line").textContent, bad: el("line").classList.contains("bad"),
      dir: el("dir").textContent,
      install: { shown: shown(el("install")), text: el("install").textContent, disabled: el("install").disabled },
      open: { shown: shown(el("open")), text: el("open").textContent },
      opts: shown(el("opts")), progress: shown(el("progress")),
      close: shown(el("close")), min: shown(min),
      done: el("root").classList.contains("done"), check: Number(check.opacity),
      startup: el("startup").getAttribute("aria-checked"), desktop: el("desktop").getAttribute("aria-checked"),
    };
  })()`);

/** A DOM click, for the buttons click() refuses on purpose: allowed here only because every command they send is faked */
const domClick = (sp, id) => sp.ev(`document.getElementById(${JSON.stringify(id)}).click()`);

const sameKeys = (o, keys) => o && typeof o === "object" && JSON.stringify(Object.keys(o).sort()) === JSON.stringify([...keys].sort());

/** Every faked request so far answered and counted (the count rises when DevTools confirms the answer, a moment after the page sees it) */
const settled = (b, sp) => b.waitUntil("faked answers counted", () => sp.fakeStats.seen === sp.fakeStats.fulfilled && sp.fakeCalls.every((c) => !c.pending), 3000).catch(() => false);

async function ended(b, proc) {
  const code = await Promise.race([proc.exited, b.sleep(10000).then(() => "timeout")]);
  if (code === "timeout") await proc.stop();
  return code;
}

/** Opens the installer, proves the real state is "no Node", fakes the commands and reloads */
async function openFaked(b, run, dirs) {
  const setup = await b.startInstaller();
  const sp = await setup.page("setup.html");
  await sp.waitFor(LOADED);
  const real = await state(sp);
  b.expect(`${run}: before the fakes, the real setup.rs answers "Falta o Node.js" (no node for it on this PATH)`, /Falta o Node\.js/.test(real.line) && real.install.disabled, real.line);

  const control = { install: [] };
  sp.fake("setup_info", () => ({ ok: { version: VERSION, dir: dirs.start, installed: false, node: "v22.14.0", nodeMin: "22.13", startup: true } }));
  sp.fake("setup_pick_folder", () => ({ ok: dirs.picked }));
  sp.fake("setup_installed", () => ({ ok: true }));
  sp.fake("setup_launch", () => ({ ok: null }));
  // Held until the scenario answers: the page sits in "installing" meanwhile
  sp.fake("setup_install", () => new Promise((resolve) => control.install.push(resolve)));
  await sp.reload();
  await sp.waitFor(LOADED);
  const info = sp.fakeCalls.find((c) => c.cmd === "setup_info");
  const dirText = await sp.text("#dir");
  if (!info || dirText !== dirs.start) throw new Error(`${run}: the reloaded page did not take the fake setup_info (dir ${dirText}, calls ${JSON.stringify(sp.fakeCalls)})`);
  const win = await b.waitUntil("installer visible", async () => {
    const w = await setup.windowOf(sp).catch(() => null);
    return w && w.info().visible ? w : null;
  });
  return { setup, sp, win, control };
}

/** Waits for the n-th setup_install to be held, then answers it */
async function answerInstall(b, control, n, answer) {
  await b.waitUntil(`setup_install #${n} held`, () => control.install.length >= n, 5000);
  control.install[n - 1](answer);
}

/** What only a real install leaves: the folders, the extracted NSIS in the installer's TEMP, an installer child process */
function traces(b, setup, dirs) {
  const temp = path.join(b.runDir, "temp-setup");
  const extracted = fs.existsSync(temp) ? fs.readdirSync(temp).filter((f) => /^Quack-Presence-Install-/i.test(f)) : [];
  // A failed read is reported as a child, never as "no child": the check must not pass on no data
  let children;
  try {
    children = b.tool("procs", setup.pid).filter((p) => !/msedgewebview2/i.test(p.name) && p.pid !== setup.pid).map((p) => p.name);
  } catch (e) {
    children = [`procs failed: ${e.message}`];
  }
  return { start: fs.existsSync(dirs.start), picked: fs.existsSync(dirs.picked), extracted, children };
}

export default async function setupFlow(b) {
  const root = path.join(b.runDir, "fake-install");
  const dirs = { start: path.join(root, "padrao", "Quack Presence"), picked: path.join(root, "escolhida", "Quack Presence") };
  const shots = [];

  // ---------- Run 1: ready, Trocar, toggles, installing, failure, Tentar de novo, done, Abrir ----------
  const one = await openFaked(b, "run 1", dirs);
  const { sp, control } = one;
  try {
    let S = await state(sp);
    b.expect("ready: Instalar on, the options panel shown, the line in grey with the version", S.install.shown && !S.install.disabled && S.install.text === "Instalar" && S.opts && !S.bad && S.line.includes(`Versão ${VERSION}.`), S);
    b.expect("ready: no progress, no Abrir, Minimizar and Fechar shown, no green check", !S.progress && !S.open.shown && S.close && S.min && !S.done, S);
    b.expect("ready: the defaults setup_info gave (Iniciar com o Windows on, atalho off)", S.startup === "true" && S.desktop === "false", { startup: S.startup, desktop: S.desktop });
    shots.push(await sp.shot("flow-1-ready"));

    // The toggles: a real click through DevTools Input (not blocked)
    await sp.click("#startup");
    await sp.click("#desktop");
    await b.sleep(150);
    S = await state(sp);
    b.expect("toggles flip: Iniciar com o Windows off, atalho on", S.startup === "false" && S.desktop === "true", { startup: S.startup, desktop: S.desktop });

    // Trocar: the dialog is the fake's answer, then setup_installed with the new folder
    await domClick(sp, "pick");
    await b.waitUntil("Trocar answered", async () => (await sp.text("#dir")) === dirs.picked, 5000);
    const pickCall = sp.fakeCalls.find((c) => c.cmd === "setup_pick_folder");
    const installedCall = sp.fakeCalls.find((c) => c.cmd === "setup_installed");
    b.expect("Trocar sends setup_pick_folder with no arguments", pickCall && (pickCall.args === null || sameKeys(pickCall.args, [])), pickCall);
    b.expect("then setup_installed with { dir: the picked folder }, as setup.rs:530 takes it", installedCall && sameKeys(installedCall.args, ["dir"]) && installedCall.args.dir === dirs.picked, installedCall);
    S = await state(sp);
    b.expect("a folder that already has it: the button says Atualizar para a <version>", S.install.text === `Atualizar para a ${VERSION}` && !S.install.disabled && S.dir === dirs.picked, S.install);

    // Instalar: held by the fake, so the page shows installing
    await domClick(sp, "install");
    await b.waitUntil("setup_install #1 held", () => control.install.length >= 1, 5000);
    await sp.waitFor("js:!document.getElementById('progress').classList.contains('hidden')", 3000);
    S = await state(sp);
    b.expect("installing: progress shown, options, Instalar and Fechar hidden, Minimizar still there", S.progress && !S.opts && !S.install.shown && !S.open.shown && !S.close && S.min, S);
    b.expect("installing: the line says Instalando", S.line.startsWith("Instalando.") && !S.bad, S.line);
    const call1 = sp.fakeCalls.filter((c) => c.cmd === "setup_install")[0];
    b.expect("setup_install sends exactly { dir, startup, desktop } with the picked folder and the flipped toggles (setup.rs:550)", call1 && sameKeys(call1.args, ["dir", "startup", "desktop"]) && call1.args.dir === dirs.picked && call1.args.startup === false && call1.args.desktop === true, call1?.args);
    shots.push(await sp.shot("flow-2-installing"));

    // It fails: the error line and the ways out
    control.install[0]({ error: FAIL_TEXT });
    await sp.waitFor("js:document.getElementById('line').classList.contains('bad')", 3000);
    S = await state(sp);
    b.expect("failure: the fake's error text in the line, in red", S.line === FAIL_TEXT && S.bad, S.line);
    b.expect("failure: Tentar de novo on, options back, Fechar back, no progress", S.install.shown && S.install.text === "Tentar de novo" && !S.install.disabled && S.opts && S.close && !S.progress && !S.open.shown, S);
    shots.push(await sp.shot("flow-3-error"));

    // Tentar de novo, which succeeds: done
    await domClick(sp, "install");
    await answerInstall(b, control, 2, { ok: null });
    await sp.waitFor("js:document.getElementById('root').classList.contains('done')", 3000);
    await b.sleep(500);
    S = await state(sp);
    b.expect("done: the green check on the logo, Abrir o Quack Presence shown", S.done && S.check === 1 && S.open.shown && S.open.text === "Abrir o Quack Presence", { done: S.done, check: S.check, open: S.open });
    b.expect("done: options, Instalar and progress gone, Fechar shown", !S.opts && !S.install.shown && !S.progress && S.close, S);
    b.expect("done: the line says Pronto with the version", S.line.startsWith(`Pronto: a ${VERSION} está instalada.`) && !S.bad, S.line);
    const call2 = sp.fakeCalls.filter((c) => c.cmd === "setup_install")[1];
    b.expect("the retry sends the same payload", call2 && JSON.stringify(call2.args) === JSON.stringify(call1.args), call2?.args);
    shots.push(await sp.shot("flow-4-done"));
    one.win.print("flow-4-done.window");

    // Abrir: setup_launch with the installed folder
    await domClick(sp, "open");
    await b.waitUntil("setup_launch sent", () => sp.fakeCalls.some((c) => c.cmd === "setup_launch" && !c.pending), 3000);
    const launch = sp.fakeCalls.find((c) => c.cmd === "setup_launch");
    b.expect("Abrir sends setup_launch with { dir: the installed folder } (setup.rs:642)", sameKeys(launch.args, ["dir"]) && launch.args.dir === dirs.picked, launch.args);

    // Nothing reached setup.rs
    await settled(b, sp);
    const installs = sp.fakeCalls.filter((c) => c.cmd === "setup_install");
    b.expect("run 1: every faked request was answered by the fake, none let through", sp.fakeStats.seen === sp.fakeStats.fulfilled && sp.fakeStats.seen === sp.fakeCalls.length && installs.length === 2 && installs.every((c) => !c.pending), { stats: sp.fakeStats, calls: sp.fakeCalls.map((c) => c.cmd) });
    b.expect("run 1: the guard still answers a blocked command (Tauri still on ipc.localhost)", await sp.guardHolds());
    const warn = sp.consoleWarnings.filter((w) => /IPC custom protocol failed/i.test(w));
    b.expect("run 1: no fallback to Tauri's postMessage IPC", warn.length === 0, sp.consoleWarnings.slice(0, 5));
    const t = traces(b, one.setup, dirs);
    b.expect("run 1: no install traces (no folder, no extracted NSIS, no child process)", !t.start && !t.picked && t.extracted.length === 0 && t.children.length === 0, t);
  } finally {
    // A held call is never left paused: it gets an answer before the page or the process goes
    for (const r of control.install) r({ error: "bancada: fim do cenário" });
  }

  await sp.click("#close");
  const code1 = await ended(b, one.setup);
  b.expect("run 1: Fechar after done ends the installer", code1 !== "timeout", `exit ${code1}`);

  // ---------- Run 2: a failure on the first try, then leave by Fechar ----------
  const two = await openFaked(b, "run 2", dirs);
  try {
    await domClick(two.sp, "install");
    await answerInstall(b, two.control, 1, { error: FAIL_TEXT });
    await two.sp.waitFor("js:document.getElementById('line').classList.contains('bad')", 3000);
    const S = await state(two.sp);
    await settled(b, two.sp);
    const call = two.sp.fakeCalls.find((c) => c.cmd === "setup_install");
    b.expect("run 2: the defaults go in the payload (start folder, startup on, atalho off)", call && call.args.dir === dirs.start && call.args.startup === true && call.args.desktop === false, call?.args);
    b.expect("run 2: failure shows the error and Fechar, a way out", S.line === FAIL_TEXT && S.bad && S.close && S.install.text === "Tentar de novo", S);
    b.expect("run 2: every faked request answered by the fake; guard holds", two.sp.fakeStats.seen === two.sp.fakeStats.fulfilled && (await two.sp.guardHolds()), two.sp.fakeStats);
    const t = traces(b, two.setup, dirs);
    b.expect("run 2: no install traces", !t.start && !t.picked && t.extracted.length === 0 && t.children.length === 0, t);
  } finally {
    for (const r of two.control.install) r({ error: "bancada: fim do cenário" });
  }
  await two.sp.click("#close");
  const code2 = await ended(b, two.setup);
  b.expect("run 2: Fechar from the error state ends the installer", code2 !== "timeout", `exit ${code2}`);

  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify({ dirs, shots: shots.map((s) => s.file) }, null, 2));
}
