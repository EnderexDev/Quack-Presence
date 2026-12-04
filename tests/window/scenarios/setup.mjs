// The installer, on its own: its window opens on the fake installer copy, it is checked and
// captured, and its close button ends the process. Owned by the installer screen task.
// master.mjs runs setupPart() too.
import fs from "node:fs";
import path from "node:path";

export async function setupPart(b, facts) {
  const setup = await b.startInstaller();
  const sp = await setup.page("setup.html");
  // The line must exist with a text of its own: a missing #line would read as loaded
  await sp.waitFor("js:(() => { const t = document.getElementById('line')?.textContent.trim(); return Boolean(t) && t !== 'Carregando...'; })()");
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
}

export default async function setup(b) {
  const facts = {};
  await setupPart(b, facts);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
