// The "Include savings" item, the week rule, matching Line Tasks to lines, and the page's totals.
import test from "node:test";
import assert from "node:assert/strict";
import { includeSavings, countsInWeek, firstCountingWeek } from "../app/js/savings.js";
import { mondayOf, isoWeek } from "../app/js/weeks.js";
import { matchSite, ambiguous, unmatchedTasks, splitSummary, squash, words } from "../app/js/match.js";
import { viewModel } from "../app/js/model.js";

test("the item's states", () => {
  assert.deepEqual(includeSavings(null), { state: "none", from: null, due: null });
  assert.deepEqual(includeSavings("- [x] Something else (done 2026-11-01)"), { state: "none", from: null, due: null });
  assert.deepEqual(includeSavings("- [ ] Include savings (due 2026-12-20)"), { state: "planned", from: null, due: "2026-12-20" });
  assert.deepEqual(includeSavings("- [x] Include savings (done 2026-11-27)"), { state: "included", from: "2026-11-27", due: null });
  assert.deepEqual(includeSavings("- [x] Include savings"), { state: "included", from: null, due: null });
  assert.equal(includeSavings("Notes\n- [ ] Other\n- [X]  include SAVINGS  (done 2026-11-30)\n").state, "included", "any case, other items and text around it");
});

test("the item from HTML and from a Jira document", () => {
  const html = '<ul data-type="task-list" data-local-id="l1"><li data-type="task-item" data-local-id="a"><input type="checkbox" checked> Include savings (done 2026-11-30)</li></ul>';
  assert.equal(includeSavings(html).from, "2026-11-30");
  const doc = { type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", attrs: { state: "DONE" }, content: [{ type: "text", text: "Include savings (done 2026-12-01)" }] }] }] };
  assert.deepEqual(includeSavings(doc), { state: "included", from: "2026-12-01", due: null });
});

test("which weeks count", () => {
  const thu = { state: "included", from: "2026-11-26" };      // a Thursday
  assert.equal(firstCountingWeek(thu), "2026-11-30");
  assert.equal(countsInWeek(thu, "2026-11-23"), false, "not the week it was ticked in");
  assert.equal(countsInWeek(thu, "2026-11-30"), true);
  const mon = { state: "included", from: "2026-12-07" };      // a Monday: that week counts
  assert.equal(countsInWeek(mon, "2026-12-07"), true);
  assert.equal(countsInWeek(mon, "2026-11-30"), false);
  assert.equal(countsInWeek({ state: "included", from: null }, "2020-01-06"), true, "no date: every week");
  assert.equal(countsInWeek({ state: "planned", due: "2026-12-01" }, "2026-12-07"), false);
  assert.equal(countsInWeek({ state: "none" }, "2026-12-07"), false);
});

test("Line Task summaries and name matching", () => {
  assert.deepEqual(splitSummary("CIP 25N - AB Inbev Rosslyn"), { line: "CIP 25N", site: "Rosslyn" });
  assert.equal(splitSummary("Something else"), null);
  assert.equal(squash("Fermentation 1 (CIP 2.5)"), squash("Fermentation 1"));
  const site = { name: "Rosslyn", lines: [{ name: "CIP-25N", devices: ["CIP-25N"] }, { name: "CIP-231", devices: ["CIP-231"], jira: "9" }, { name: "CIP-999", devices: ["CIP-999"] }] };
  const tasks = [
    { id: "1", key: "DE-1", summary: "CIP 25N - AB Inbev Rosslyn" },
    { id: "2", key: "DE-2", summary: "CIP 25N - AB Inbev Alrode" },     // another site
    { id: "9", key: "DE-9", summary: "Renamed line - AB Inbev Rosslyn" },
  ];
  const m = matchSite(site, tasks);
  assert.deepEqual([m.get("CIP-25N").task.key, m.get("CIP-25N").by], ["DE-1", "name"]);
  assert.deepEqual([m.get("CIP-231").task.key, m.get("CIP-231").by], ["DE-9", "id"], "the mapping's id wins over the name");
  assert.equal(m.has("CIP-999"), false);
});

test("loose and partial matching", () => {
  assert.deepEqual(words("GPA-Cold-SV-CIP"), ["gpa", "cold", "small", "vessel"]);
  assert.deepEqual(words("Chips CIP Header #1"), ["chips", "header", "1"]);
  assert.deepEqual(words("CIP140 L1"), words("CIP 140-1"), "L1 is line 1");
  assert.equal(squash("Jundiaí"), squash("Jundiai"), "accents don't matter");
  const L = (name) => ({ name, devices: [name] });
  const T = (id, line, site = "Testville") => ({ id, key: `DE-${id}`, summary: `${line} - AB Inbev ${site}` });
  const site = { name: "Testville", lines: [L("BBT-Vessel-CIP-1"), L("GPA-Cold-SV-CIP"), L("Cold CIP Line"), L("Yeast1"), L("Filtration"), L("CIP Soda"), L("Tank-1"), L("Tank-2"), L("Wort")] };
  const tasks = [T(1, "BBT Vessel 1"), T(2, "GPA Cold CIP Station Small Vessel Circuit"), T(3, "Fermentation Cold (Cold CIP)"),
    T(4, "Yeast CIP 1"), T(5, "Yeast CIP 2"), T(6, "Filtration 1"), T(7, "Soda Quente"), T(8, "Tank 1"), T(9, "Wort Rack"), T(10, "Wort Cooling 1")];
  const m = matchSite(site, tasks), by = (n) => m.get(n) && [m.get(n).task.key, m.get(n).by];
  assert.deepEqual(by("BBT-Vessel-CIP-1"), ["DE-1", "loose"]);
  assert.deepEqual(by("GPA-Cold-SV-CIP"), ["DE-2", "loose"], "SV reads as small vessel");
  assert.deepEqual(by("Cold CIP Line"), ["DE-3", "loose"], "the parenthesis counts as a name");
  assert.deepEqual(by("Yeast1"), ["DE-4", "loose"]);
  assert.deepEqual(by("Filtration"), ["DE-6", "partial"]);
  assert.deepEqual(by("CIP Soda"), ["DE-7", "partial"]);
  assert.deepEqual(by("Tank-1"), ["DE-8", "name"]);
  assert.equal(m.has("Tank-2"), false, "numbers must agree");
  assert.equal(m.has("Wort"), false, "two partial candidates: no match");
  assert.deepEqual(ambiguous(site, tasks).get("Wort").map((t) => t.key), ["DE-9", "DE-10"]);
});

test("totals count only the lines whose savings count", () => {
  const row = (a, rec = 1000) => ({ washes: 1, time: { recordedS: rec, actualS: a, projectedS: 5, actualPct: (100 * a) / (rec + a), projectedPct: 0 }, caustic: null });
  const DATA = {
    weeks: [{ start: "2026-11-30", end: "2026-12-06", week: 49 }, { start: "2026-12-07", end: "2026-12-13", week: 50 }],
    sites: [{ id: "x", name: "Xville", zone: "AFR",
      weeks: { "2026-11-30": { status: "downloaded", total: row(30, 3000) }, "2026-12-07": { status: "downloaded", total: row(30, 3000) } },
      lines: [
        { name: "L1", devices: ["L1"], dose: [], weeks: { "2026-11-30": row(10), "2026-12-07": row(10) } },
        { name: "L2", devices: ["L2"], dose: [], weeks: { "2026-11-30": row(20), "2026-12-07": row(20) } },
        { name: "L3", devices: ["L3"], dose: [], weeks: { "2026-12-07": row(0) } },
      ] }],
  };
  const tasks = [
    { id: "1", key: "DE-1", summary: "L1 - AB Inbev Xville", status: "Operational", savings: "- [x] Include savings (done 2026-12-03)" },
    { id: "2", key: "DE-2", summary: "L2 - AB Inbev Xville", status: "Validation", savings: "- [ ] Include savings (due 2026-12-20)" },
  ];
  const jira = { phase: "ready", tasks };
  const w50 = viewModel(DATA, "2026-12-07", jira, { field: "customfield_1" });
  const st = Object.fromEntries(w50.zones[0].sites[0].lines.map((l) => [l.name, l.state]));
  assert.deepEqual(st, { L1: "counts", L2: "planned", L3: "nojira" });
  assert.equal(w50.totals.time.actualS, 10);
  assert.equal(w50.totals.time.notCountedS, 20);
  assert.equal(w50.checked, true);
  const w49 = viewModel(DATA, "2026-11-30", jira, { field: "customfield_1" });
  assert.equal(w49.zones[0].sites[0].lines[0].state, "later", "ticked on Thursday 3 Dec: week 49 doesn't count");
  assert.equal(w49.totals.time.actualS, 0);
  // Without the field (or without Jira) nothing is checked and every line counts.
  const open = viewModel(DATA, "2026-12-07", jira, { field: null });
  assert.equal(open.checked, false);
  assert.equal(open.totals.time.actualS, 30);
  assert.equal(viewModel(DATA, "2026-12-07", { phase: "off" }, { field: "customfield_1" }).totals.time.actualS, 30);
  // The trend lists the weeks up to the chosen one, with each week's state.
  assert.deepEqual(w50.zones[0].sites[0].lines[0].trend.map((t) => t.state), ["later", "counts"]);
});

test("weeks", () => {
  assert.equal(mondayOf("2026-12-13"), "2026-12-07");
  assert.equal(mondayOf("2026-12-07"), "2026-12-07");
  assert.equal(isoWeek("2026-12-07"), 50);
  assert.equal(isoWeek("2027-01-04"), 1);
});

test("ticking and unticking Include savings changes only its line, with its start date", async () => {
  const { setIncludeSavings: set } = await import("../app/js/savings.js");
  assert.equal(set("- [ ] Include savings", { done: true, from: "2026-12-07" }), "- [x] Include savings (from 2026-12-07)");
  assert.equal(set("- [x] Include savings (from 2026-12-07)", { done: false, from: "2026-12-07" }), "- [ ] Include savings (from 2026-12-07)", "the start date stays");
  assert.equal(set("- [ ] Include savings", { done: true }), "- [x] Include savings", "no start date: every week");
  assert.equal(set("", { done: false }), "- [ ] Include savings", "added when missing");
  assert.equal(set("Note", { done: true, from: "2026-12-01" }), "- [x] Include savings (from 2026-12-01)\n\nNote", "added on top");
  assert.equal(set("Note\n- [x] include savings (done 2026-11-27)", { done: true, from: "2026-12-14" }), "Note\n- [x] Include savings (from 2026-12-14)", "other lines kept");
});

test("the start date decides the first week", async () => {
  const { includeSavings: inc, firstCountingWeek: first, countsInWeek: counts } = await import("../app/js/savings.js");
  const a = inc("- [x] Include savings (from 2026-12-10)");
  assert.deepEqual(a, { state: "included", from: "2026-12-10", due: null });
  assert.equal(first(a), "2026-12-14", "mid-week: the next Monday");
  assert.equal(counts(a, "2026-12-07"), false);
  assert.equal(counts(a, "2026-12-14"), true);
  assert.equal(first(inc("- [x] Include savings (from 2026-12-07)")), "2026-12-07", "a Monday: that week");
  assert.equal(inc("- [ ] Include savings (from 2027-01-04)").state, "planned");
  assert.equal(inc("- [x] Include savings (done 2026-11-27)").from, "2026-11-27", "an older (done …) date reads as the start");
});

test("matching keeps taken Line Tasks by key, so answers without ids still match each line", () => {
  const site = { name: "Xville", lines: [{ name: "Tank-1" }, { name: "Tank-2" }] };
  const tasks = [{ key: "DE-1", summary: "Tank 1 - AB Inbev Xville" }, { key: "DE-2", summary: "Tank 2 - AB Inbev Xville" }, { key: "DE-3", summary: "Other - AB Inbev Xville" }];
  const m = matchSite(site, tasks);
  assert.deepEqual([m.get("Tank-1")?.task.key, m.get("Tank-2")?.task.key], ["DE-1", "DE-2"]);
  assert.deepEqual(unmatchedTasks(site, tasks, m).map((t) => t.key), ["DE-3"]);
});
