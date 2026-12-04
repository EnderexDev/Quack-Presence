// The three screens end to end, in one run: the tray panel, Settings and its three tabs, Cancelar,
// the installer and its close button. Each screen's steps live in its own scenario (tray.mjs,
// settings.mjs, setup.mjs), which also runs alone; this one chains them on one app, as before the
// split. Also records what the redesign needs to know about each window (styles, DWM attributes,
// hit-test answers), into <out>/facts.json.
import fs from "node:fs";
import path from "node:path";
import { settingsPart } from "./settings.mjs";
import { setupPart } from "./setup.mjs";
import { stopApp, trayPart } from "./tray.mjs";

export default async function master(b) {
  const facts = {};
  const app = await b.startApp();
  await trayPart(b, app, facts);
  await settingsPart(b, app, facts);
  await setupPart(b, facts);
  await stopApp(b, app);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
