#!/usr/bin/env node
// What the app shows, from the calculated weeks: reads data/processed/_weekly/*/abi__*__savings.json (written by
// scripts/savings.py, the one calculation in this repository) and mapping/jira.json (pinned Line Tasks), and writes
// app/js/data.js. It calculates nothing: amounts and percentages are copied, and unknown stays null (never zero).
// Deterministic: the same inputs give the same bytes.
//   node tools/build.mjs            build
//   node tools/build.mjs --check    fail when app/js/data.js is out of date
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isoWeek } from "../app/js/weeks.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const pins = JSON.parse(fs.readFileSync(path.join(ROOT, "mapping", "jira.json"), "utf8")).sites ?? {};

const WEEKLY = path.join(ROOT, "data", "processed", "_weekly");
const files = fs.readdirSync(WEEKLY).flatMap((y) => {
  const dir = path.join(WEEKLY, y);
  return fs.statSync(dir).isDirectory() ? fs.readdirSync(dir).filter((f) => /^abi__.*__savings\.json$/.test(f)).map((f) => path.join(dir, f)) : [];
}).sort();
if (!files.length) { console.error("no data/processed/_weekly/*/abi__*__savings.json: run scripts/savings.py calculate first"); process.exit(2); }

// A metric as the page reads it, or null when nothing about it is known. Percentages are the calculation's own:
// the reference % (savings ÷ (usage + actualized)). Without an actualized figure (the model isn't deployed) there is
// no reference base: projected savings above zero then show the calculation's projected ÷ recorded usage % instead
// (projectedBase "usage"), and no savings at all show nothing ("—").
const metric = (m, names) => {
  if (!m || ![m.usage, m.actualized, m.projected].some((v) => v != null)) return null;
  let projectedPct = m.projected_reference_pct, projectedBase = "reference";
  if (projectedPct == null && m.actualized == null) {
    projectedPct = m.projected > 0 ? m.projected_reported_usage_pct : null;
    projectedBase = projectedPct == null ? null : "usage";
  }
  return { [names[0]]: m.usage, [names[1]]: m.actualized, [names[2]]: m.projected, actualPct: m.actualized_reference_pct, projectedPct, projectedBase };
};
const time = (m) => metric(m, ["recordedS", "actualS", "projectedS"]);
const caustic = (m) => metric(m, ["usedL", "actualL", "projectedL"]);

const weeks = [], sites = new Map();
for (const file of files) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const { start_date: start, end_date: end } = j.reporting_period;
  weeks.push({ start, end, week: isoWeek(start) });
  for (const s of j.sites) {
    const site = sites.get(s.site_id) ?? { id: s.site_id, name: s.site_name, zone: s.zone, weeks: {}, lines: new Map() };
    site.name = s.site_name; site.zone = s.zone; // the latest week names the site
    sites.set(s.site_id, site);
    site.weeks[start] = {
      status: s.export_status, reason: s.export_reason ?? null, state: s.state, url: s.insights_links?.summary ?? null,
      total: { washes: s.row_count, time: time(s.metrics?.time), caustic: caustic(s.metrics?.caustic) },
    };
  }
  for (const l of j.lines) {
    const site = sites.get(l.site_id);
    const id = l.line_key ?? `${l.site_id}:${l.line_name}`; // the device id; an unmapped (additional) line has none
    const line = site.lines.get(id) ?? { id, name: l.line_name, deviceId: l.device_id ?? null, devices: [], jira: pins[l.site_id]?.[l.line_name] ?? null, weeks: {} };
    line.name = l.line_name;
    line.devices = [...new Set([...line.devices, ...(l.csv_device_names ?? [])])].sort();
    line.weeks[start] = {
      state: l.state, washes: l.row_count, url: l.insights_links?.summary ?? null,
      time: time(l.metrics?.time), caustic: caustic(l.metrics?.caustic),
    };
    site.lines.set(id, line);
  }
}

const natural = (a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
const ZONES = ["AFR", "APAC", "EUR", "MAZ", "NAZ", "SAZ"];
const zoneRank = (z) => (ZONES.indexOf(z) < 0 ? 99 : ZONES.indexOf(z));
const DATA = {
  weeks: weeks.sort((a, b) => a.start.localeCompare(b.start)),
  sites: [...sites.values()]
    .sort((a, b) => zoneRank(a.zone) - zoneRank(b.zone) || natural(a.name, b.name))
    .map((s) => ({ ...s, lines: [...s.lines.values()].sort((a, b) => natural(a.name, b.name)) })),
};
const content = "// Built by tools/build.mjs from data/processed/_weekly/*/abi__*__savings.json and mapping/jira.json. Don't edit: rebuild.\n" +
  `export const DATA = ${JSON.stringify(DATA)};\n`;

const out = path.join(ROOT, "app", "js", "data.js");
const now = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : null;
if (now === content) console.log(`${weeks.length} week(s), ${sites.size} site(s), nothing changed`);
else if (check) { console.error("app/js/data.js is out of date: run node tools/build.mjs"); process.exit(1); }
else { fs.writeFileSync(out, content); console.log(`wrote app/js/data.js: ${weeks.length} week(s), ${sites.size} site(s)`); }
