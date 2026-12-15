// The calculation against the real 7–13 Dec 2026 exports and the figures of the Insights HTML export for that week.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseCsv, siteWeek, causticSource, mondayOf, isoWeek } from "../app/js/calc.js";

const mapping = JSON.parse(fs.readFileSync(new URL("../mapping/lines.json", import.meta.url), "utf8"));
const week = (site) => siteWeek(parseCsv(fs.readFileSync(new URL(`../data/raw/${site}/2026/${site}__2026-12-07__2026-12-13__insights-summary.csv`, import.meta.url), "utf8")), mapping.sites[site]);
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

test("CSV: quotes, commas, doubled quotes, newlines in a field, CRLF", () => {
  const { columns, records } = parseCsv('a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n1,,3\r\n');
  assert.deepEqual(columns, ["a", "b", "c"]);
  assert.deepEqual(records, [{ a: "x, y", b: 'say "hi"', c: "line1\nline2" }, { a: "1", b: "", c: "3" }]);
  assert.deepEqual(parseCsv("a,b\n").records, []);
});

test("Alrode time savings match the Insights export, per line and for the site", () => {
  const w = week("alrode");
  const want = { "BBT-Vessel-CIP-1": [0.7, 0.4], "BBT-Vessel-CIP-2": [3.7, 3.2], "Cellar-2-CIP": [2.2, 0.7], "GPA-Cold-FV-CIP-1": [4.8, 0.1],
    "GPA-Hot-CIP-Line-2": [6.8, 0], "GPA-Hot-CIP-Line-3": [9.4, 1.6], "GPA-Hot-CIP-Line-4": [7.6, 1.0] };
  for (const [line, [a, p]] of Object.entries(want)) {
    assert.equal(r1(w.lines[line].time.actualPct), a, `${line} actual`);
    assert.equal(r1(w.lines[line].time.projectedPct), p, `${line} projected`);
  }
  assert.equal(r1(w.total.time.actualPct), 4.3);
  assert.equal(r1(w.total.time.projectedPct), 0.8);
  assert.equal(w.source, null, "Alrode's export has no caustic pair used here");
  assert.deepEqual(w.unmapped, []);
});

test("Newlands caustic savings match the Insights export (dose devices on their lines)", () => {
  const w = week("newlands");
  assert.equal(w.source, "saved_percentage");
  for (const [line, v] of Object.entries({ "BH 2 WORT": 44.2, "BH CIP 1": 32.2, "BH CIP 2": 36.3, "FV CIP 2": 9.3 })) assert.equal(r1(w.lines[line].caustic.actualPct), v, line);
  assert.equal(r1(w.total.caustic.actualPct), 22.4);
});

test("every exported device is in the mapping, and a device is on one line only", () => {
  for (const site of fs.readdirSync(new URL("../data/raw/", import.meta.url))) {
    if (!fs.existsSync(new URL(`../data/raw/${site}/2026/${site}__2026-12-07__2026-12-13__insights-summary.csv`, import.meta.url))) continue;
    assert.deepEqual(week(site).unmapped, [], site);
    const all = (mapping.sites[site]?.lines ?? []).flatMap((l) => [...l.devices, ...l.dose]).concat(mapping.sites[site]?.site_dose ?? []);
    assert.equal(new Set(all).size, all.length, `${site}: a device listed twice`);
  }
});

test("an empty export gives empty rows, not zeros", () => {
  const w = week("jacarei");
  assert.equal(w.total.washes, 0);
  assert.equal(w.total.time, null);
  assert.equal(w.total.caustic, null);
});

test("a site's line without washes gets a row with no figures", () => {
  const w = siteWeek(parseCsv("device_name,time_second,time_savings_second\nA,100,10\n"), { lines: [{ name: "A", devices: ["A"], dose: [] }, { name: "B", devices: ["B"], dose: [] }] });
  assert.equal(w.lines.B.washes, 0);
  assert.equal(w.lines.B.time, null);
  assert.equal(r1(w.lines.A.time.actualPct), 9.1); // 10 / (100 + 10)
});

test("caustic source: the first pair the export has", () => {
  assert.equal(causticSource(["caustic_volume_usage_liter", "caustic_volume_usage_savings_liter"]).id, "volume_usage");
  assert.equal(causticSource(["caustic_saved_percentage_liter", "caustic_saved_percentage_savings_liter", "caustic_volume_usage_liter", "caustic_volume_usage_savings_liter"]).id, "saved_percentage");
  assert.equal(causticSource(["caustic_liter"]), null);
});

test("weeks", () => {
  assert.equal(mondayOf("2026-12-13"), "2026-12-07");
  assert.equal(mondayOf("2026-12-07"), "2026-12-07");
  assert.equal(isoWeek("2026-12-07"), 50);
  assert.equal(isoWeek("2027-01-04"), 1);
});
