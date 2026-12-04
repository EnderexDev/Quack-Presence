// The three screens end to end, in one run: each screen's whole scenario, one after the other.
// tray.mjs (the panel and every state the fake feed and the updater views give), settings.mjs (the
// wide window, its three tabs, Salvar, Esc, Cancelar, the invalid config.json) and setup.mjs (the
// installer, its controls and the layout-only states). Each starts and stops its own app, so a
// screen never inherits another one's leftovers beyond config.json, which each scenario restores.
// Each writes <out>/facts.json: master keeps them under the screen's name in one facts.json.
import fs from "node:fs";
import path from "node:path";
import settings from "./settings.mjs";
import setup from "./setup.mjs";
import tray from "./tray.mjs";

export default async function master(b) {
  const facts = {};
  const file = path.join(b.outDir, "facts.json");
  for (const [name, run] of [["tray", tray], ["settings", settings], ["setup", setup]]) {
    b.log(`master: ${name}`);
    await run(b);
    try {
      facts[name] = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      facts[name] = { error: String(error) };
    }
  }
  fs.writeFileSync(file, JSON.stringify(facts, null, 2));
}
