#!/usr/bin/env node
// Adds every device in the raw exports that mapping/lines.json doesn't know yet, by a naming rule, and marks what it
// added with "review": true. Never changes or removes an entry that is there: the mapping is kept by hand after this.
//   node tools/seed-mapping.mjs            (writes mapping/lines.json)
// Rule: "<line>-Caustic-Dose", "<line>-Acid-Dose", "Caustic-<line>" → a dose device of <line> when <line> is a device
// of the site; any other name with Dose / Dosage / Makeup / Chem in it → a site-level dose device; the rest → a line of
// its own, named as the device.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "../app/js/calc.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "mapping", "lines.json");
const mapping = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : { schema_version: 1, sites: {} };
const natural = (a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

const raw = path.join(ROOT, "data", "raw");
let added = 0;
for (const site of fs.readdirSync(raw).sort()) {
  const names = new Set();
  for (const year of fs.readdirSync(path.join(raw, site))) {
    for (const f of fs.readdirSync(path.join(raw, site, year)).filter((f) => f.endsWith(".csv"))) {
      for (const r of parseCsv(fs.readFileSync(path.join(raw, site, year, f), "utf8")).records) names.add(r.device_name.trim());
    }
  }
  if (!names.size) continue;
  const sm = (mapping.sites[site] ??= { lines: [], site_dose: [] });
  sm.site_dose ??= [];
  const known = new Set([...sm.lines.flatMap((l) => [...(l.devices ?? []), ...(l.dose ?? [])]), ...sm.site_dose]);
  const isDose = (n) => /dose|dosage|makeup|chem/i.test(n) || /^caustic-/i.test(n);
  for (const n of [...names].filter((n) => !isDose(n) && !known.has(n)).sort(natural)) {
    sm.lines.push({ name: n, devices: [n], dose: [], jira: null, review: true }); known.add(n); added++;
  }
  for (const n of [...names].filter((n) => isDose(n) && !known.has(n)).sort(natural)) {
    const base = n.replace(/-(caustic|acid)-dose$/i, "").replace(/^caustic-/i, "");
    const line = base !== n ? sm.lines.find((l) => (l.devices ?? []).includes(base)) : null;
    if (line) { line.dose.push(n); line.review = true; } else sm.site_dose.push(n);
    known.add(n); added++;
  }
  sm.lines.sort((a, b) => natural(a.name, b.name));
}
mapping.sites = Object.fromEntries(Object.entries(mapping.sites).sort(([a], [b]) => a.localeCompare(b)));
fs.mkdirSync(path.dirname(FILE), { recursive: true });
fs.writeFileSync(FILE, JSON.stringify(mapping, null, 2) + "\n");
console.log(`${added} device(s) added to mapping/lines.json`);
