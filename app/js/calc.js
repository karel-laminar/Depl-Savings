// The savings calculation, the same in the build (tools/build.mjs, Node) and the page (pure, no DOM, no Jira).
// From one site's raw weekly Insights Summary export (data/raw) and the device-to-line mapping (mapping/lines.json)
// to one row per line, plus the site's total.
//
// Time (the same as the Insights HTML export, checked against 7–13 Dec 2026: Alrode 4.3%, GPA-Hot-CIP-Line-3 9.4%):
//   recorded  = time_second of every wash of the line's devices, its dose devices included
//   actual    = time_savings_second,  projected = time_predicted_savings_second
//   actual %  = actual / (recorded + actual),  projected % = projected / (recorded + actual)
// Caustic: the export's columns differ per site, so the first pair a site's export has is used (CAUSTIC_SOURCES).
// Rows without a value count as nothing (never as zero recorded: a line with no value is "—", not 0%).

export const CAUSTIC_SOURCES = [
  { id: "saved_percentage", used: "caustic_saved_percentage_liter", actual: "caustic_saved_percentage_savings_liter", projected: "caustic_saved_percentage_predicted_savings_liter" },
  { id: "volume_usage", used: "caustic_volume_usage_liter", actual: "caustic_volume_usage_savings_liter", projected: "caustic_volume_usage_predicted_savings_liter" },
];

// RFC 4180 CSV → array of objects keyed by the header. Quoted fields may hold commas, quotes ("") and newlines.
export function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false;
  const s = String(text ?? "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(f); f = ""; rows.push(row); row = [];
    } else f += c;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter((r) => !(r.length === 1 && r[0] === ""));
  if (!head) return { columns: [], records: [] };
  return { columns: head, records: body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))) };
}

const num = (v) => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

// The caustic columns this export has (the first source whose used and actual columns are both in the header), or null.
export const causticSource = (columns) => CAUSTIC_SOURCES.find((s) => columns.includes(s.used) && columns.includes(s.actual)) ?? null;

// The mapping's lines for a site → device name → { line, role } (role "main" or "dose"); site-level dose devices have
// line null. Names are matched exactly, after trimming (the export has "CIP Soda " with a trailing space).
export function deviceIndex(siteMapping) {
  const idx = new Map();
  for (const l of siteMapping?.lines ?? []) {
    for (const d of l.devices ?? []) idx.set(d.trim(), { line: l.name, role: "main" });
    for (const d of l.dose ?? []) if (!idx.has(d.trim())) idx.set(d.trim(), { line: l.name, role: "dose" });
  }
  for (const d of siteMapping?.site_dose ?? []) if (!idx.has(d.trim())) idx.set(d.trim(), { line: null, role: "site_dose" });
  return idx;
}

const empty = () => ({ washes: 0, devices: new Set(), recorded: 0, tA: 0, tP: 0, hasTime: false, cUsed: 0, cA: 0, cP: 0, hasCaustic: false });
function add(acc, r, src) {
  acc.washes++; acc.devices.add(r.device_name.trim());
  const t = num(r.time_second);
  if (t != null) { acc.recorded += t; acc.hasTime = true; }
  acc.tA += num(r.time_savings_second) ?? 0;
  acc.tP += num(r.time_predicted_savings_second) ?? 0;
  if (src) {
    const u = num(r[src.used]), a = num(r[src.actual]), p = num(r[src.projected]);
    if (u != null || a != null) acc.hasCaustic = true;
    acc.cUsed += u ?? 0; acc.cA += a ?? 0; acc.cP += p ?? 0;
  }
}
const pct = (part, base) => (base > 0 ? (100 * part) / base : null);
const round = (v, d = 3) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
function finish(acc) {
  const tBase = acc.recorded + acc.tA, cBase = acc.cUsed + acc.cA;
  return {
    washes: acc.washes,
    devices: [...acc.devices].sort(),
    time: acc.hasTime ? { recordedS: round(acc.recorded, 0), actualS: round(acc.tA, 1), projectedS: round(acc.tP, 1), actualPct: round(pct(acc.tA, tBase)), projectedPct: round(pct(acc.tP, tBase)) } : null,
    caustic: acc.hasCaustic ? { usedL: round(acc.cUsed, 1), actualL: round(acc.cA, 1), projectedL: round(acc.cP, 1), actualPct: round(pct(acc.cA, cBase)), projectedPct: round(pct(acc.cP, cBase)) } : null,
  };
}

// One site's week: { columns, records } from parseCsv and the site's mapping → { source, lines: {name: row},
// total: row, unmapped: [device names not in the mapping] }. Every mapped line gets a row (washes 0 when it has none);
// unmapped devices and site-level dose devices count in the site total only.
export function siteWeek({ columns, records }, siteMapping) {
  const src = causticSource(columns), idx = deviceIndex(siteMapping);
  const lines = new Map((siteMapping?.lines ?? []).map((l) => [l.name, empty()]));
  const total = empty(), unmapped = new Set();
  for (const r of records) {
    const name = String(r.device_name ?? "").trim();
    add(total, r, src);
    const hit = idx.get(name);
    if (!hit) { unmapped.add(name); continue; }
    if (hit.line) add(lines.get(hit.line), r, src);
  }
  return {
    source: src?.id ?? null,
    lines: Object.fromEntries([...lines].map(([n, a]) => [n, finish(a)])),
    total: finish(total),
    unmapped: [...unmapped].sort(),
  };
}

// ---- Weeks ----
// Monday of the week holding an ISO date (YYYY-MM-DD), as YYYY-MM-DD.
export function mondayOf(iso) {
  const d = new Date(iso + "T12:00:00Z"), dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
// ISO week number of a date.
export function isoWeek(iso) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const y1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - y1) / 864e5 - 3 + ((y1.getUTCDay() + 6) % 7)) / 7);
}
