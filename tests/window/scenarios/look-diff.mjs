// Compares two styles.json dumps of look.mjs (before and after) and prints every value that
// differs, one line each, then the count. Not a scenario: run it with node.
//   node tests/window/scenarios/look-diff.mjs <before>/styles.json <after>/styles.json
import fs from "node:fs";

const [a, b] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
let diffs = 0;
const walk = (x, y, at) => {
  if (typeof x !== "object" || x === null || typeof y !== "object" || y === null) {
    if (JSON.stringify(x) !== JSON.stringify(y)) {
      diffs++;
      console.log(`${at}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
    }
    return;
  }
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${at}.${k}`);
};
walk(a, b, "");
console.log(`${diffs} differences`);
