#!/usr/bin/env node
// From the raw weekly exports to what the app shows. For every week in manifests/ and every site in it:
//   data/processed/{site}/{year}/{site}__{start}__{end}__line-savings.csv   one row per mapped line, then the site total
//   app/js/data.js                                                        every week and site, for the page
// Reads only: manifests/*.json, data/raw (never changed), mapping/lines.json. Deterministic: the same inputs give the
// same bytes, so a rebuild with nothing new changes nothing in Git.
//   node tools/build.mjs            build
//   node tools/build.mjs --check    fail when a built file is out of date (for CI / before committing)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseCsv, siteWeek, isoWeek } from "../app/js/calc.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const mapping = JSON.parse(read("mapping/lines.json"));
const out = new Map(); // relative path → content
const problems = [];

const manifests = fs.readdirSync(path.join(ROOT, "manifests")).filter((f) => f.endsWith(".json")).sort();
const weeks = [];
const sites = new Map();

for (const mf of manifests) {
  const m = JSON.parse(read(`manifests/${mf}`));
  const { start_date: start, end_date: end } = m.reporting_period;
  weeks.push({ start, end, week: isoWeek(start) });
  for (const s of m.sites) {
    const site = sites.get(s.site_id) ?? { id: s.site_id, name: s.site_name, zone: s.zone, weeks: {}, lines: new Map() };
    site.name = s.site_name; site.zone = s.zone; // the latest manifest names the site
    sites.set(s.site_id, site);
    const wk = { status: s.status, reason: s.reason ?? null, url: s.source_url ?? null };
    site.weeks[start] = wk;
    const sm = mapping.sites[s.site_id] ?? { lines: [], site_dose: [] };
    for (const l of sm.lines) {
      if (!site.lines.has(l.name)) site.lines.set(l.name, { name: l.name, jira: l.jira ?? null, devices: l.devices ?? [], dose: l.dose ?? [], review: !!l.review, weeks: {} });
    }
    if (!s.raw_file) continue;
    const bytes = fs.readFileSync(path.join(ROOT, s.raw_file));
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");
    if (s.sha256 && sha !== s.sha256) problems.push(`${s.raw_file}: SHA-256 differs from the manifest`);
    const res = siteWeek(parseCsv(bytes.toString("utf8")), sm);
    Object.assign(wk, { source: res.source, total: slim(res.total), unmapped: res.unmapped });
    for (const [name, row] of Object.entries(res.lines)) site.lines.get(name).weeks[start] = slim(row);
    if (res.unmapped.length) problems.push(`${s.site_id} ${start}: device(s) not in mapping/lines.json: ${res.unmapped.join(", ")} (run tools/seed-mapping.mjs)`);
    out.set(`data/processed/${s.site_id}/${start.slice(0, 4)}/${s.site_id}__${start}__${end}__line-savings.csv`, lineCsv(res, sm, s.raw_file));
  }
}

function slim(r) { return { washes: r.washes, time: r.time, caustic: r.caustic }; }

function lineCsv(res, sm, rawFile) {
  const head = ["line", "jira_issue_id", "devices", "washes", "time_recorded_s", "time_actual_s", "time_projected_s", "time_actual_pct", "time_projected_pct",
    "caustic_source", "caustic_used_l", "caustic_actual_l", "caustic_projected_l", "caustic_actual_pct", "caustic_projected_pct", "raw_file"];
  const q = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const row = (name, jira, r) => [name, jira, r.devices.join(" | "), r.washes, r.time?.recordedS, r.time?.actualS, r.time?.projectedS, r.time?.actualPct, r.time?.projectedPct,
    r.caustic ? res.source : "", r.caustic?.usedL, r.caustic?.actualL, r.caustic?.projectedL, r.caustic?.actualPct, r.caustic?.projectedPct, rawFile].map(q).join(",");
  const lines = sm.lines.map((l) => row(l.name, l.jira ?? "", res.lines[l.name]));
  return [head.join(","), ...lines, row("(site total)", "", res.total)].join("\n") + "\n";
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
out.set("app/js/data.js", "// Built by tools/build.mjs from manifests/, data/raw and mapping/lines.json. Don't edit: rebuild.\n" +
  `export const DATA = ${JSON.stringify(DATA)};\n`);

let stale = 0;
for (const [p, content] of out) {
  const abs = path.join(ROOT, p);
  const now = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
  if (now === content) continue;
  stale++;
  if (check) { console.error(`out of date: ${p}`); continue; }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  console.log(`wrote ${p}`);
}
for (const p of problems) console.warn(`warning: ${p}`);
if (check && stale) { console.error(`${stale} file(s) out of date: run node tools/build.mjs`); process.exit(1); }
console.log(`${weeks.length} week(s), ${sites.size} site(s)${stale ? "" : ", nothing changed"}`);
