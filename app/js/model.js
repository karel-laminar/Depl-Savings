// What the page shows, from the built data (data.js), the chosen week and what Jira answered (pure).
import { includeSavings, countsInWeek, firstCountingWeek } from "./savings.js";
import { matchSite, ambiguous, unmatchedTasks } from "./match.js";
import { SAVINGS_FIELD, TREND_WEEKS } from "./config.js";

// A line's state in a week, for its badge and whether its savings count in the totals:
//   counts     "Include savings" ticked, from before this week (or with no date)
//   later      ticked, but from a later week
//   planned    the item is there, not ticked (its due date shown)
//   notset     the Line Task has no "Include savings" item
//   nojira     no Line Task for this line (mapping or name)
//   unchecked  Jira not read (not connected, or the field isn't set up): counted, and the page says so
export const STATES = {
  counts: { label: "Counts", counted: true },
  later: { label: "Counts later", counted: false },
  planned: { label: "Planned", counted: false },
  notset: { label: "Not included", counted: false },
  nojira: { label: "No Jira line", counted: false },
  unchecked: { label: "Jira not checked", counted: true },
};

export const jiraChecks = (jira, field = SAVINGS_FIELD) => jira?.phase === "ready" && !!field;

export function lineState(line, week, jira, match, field = SAVINGS_FIELD) {
  if (!jiraChecks(jira, field)) return { state: "unchecked", info: null };
  if (!match) return { state: "nojira", info: null };
  const info = includeSavings(match.task.savings);
  if (info.state === "none") return { state: "notset", info };
  if (info.state === "planned") return { state: "planned", info };
  return { state: countsInWeek(info, week) ? "counts" : "later", info, first: firstCountingWeek(info) };
}

// A week's line row holds no data: no source records, the site wasn't exported, or no row at all.
export const NO_DATA = new Set(["no_records", "not_exported"]);
export const hasData = (row) => !!row && !NO_DATA.has(row.state);

const recent = (weeks, week, n) => { const i = weeks.findIndex((w) => w.start === week); return weeks.slice(Math.max(0, i - n + 1), i + 1); };

// The whole page for one week.
// field: the "Include savings" field id (config.js; tests give their own).
export function viewModel(DATA, week, jira, { field = SAVINGS_FIELD } = {}) {
  const tasks = jira?.phase === "ready" ? jira.tasks : [];
  const trendWeeks = recent(DATA.weeks, week, TREND_WEEKS);
  const tot = { tRec: 0, tA: 0, tP: 0, tNot: 0, cUsed: 0, cA: 0, cP: 0, cNot: 0, notLines: 0 };
  const zones = [];
  for (const site of DATA.sites) {
    const wk = site.weeks[week] ?? { status: "not_in_week" };
    const matched = matchSite(site, tasks), ties = tasks.length ? ambiguous(site, tasks) : new Map();
    const lines = site.lines.map((l) => {
      const match = matched.get(l.name) ?? null;
      const st = lineState(l, week, jira, match, field);
      const row = l.weeks[week] ?? null;
      const counted = STATES[st.state].counted;
      // Unknown amounts (null) add nothing: they are not zero, and the totals only sum what is known.
      const t = row?.time, c = row?.caustic, n = (v) => v ?? 0;
      if (t) { if (counted) { tot.tA += n(t.actualS); tot.tP += n(t.projectedS); } else { tot.tNot += n(t.actualS); if (n(t.actualS) > 0) tot.notLines++; } }
      if (c) { if (counted) { tot.cA += n(c.actualL); tot.cP += n(c.projectedL); } else tot.cNot += n(c.actualL); }
      return {
        site: site.id, name: l.name, deviceId: l.deviceId, devices: l.devices, row, data: hasData(row), match, ties: ties.get(l.name) ?? [], ...st,
        trend: trendWeeks.map((w) => ({ week: w, row: l.weeks[w.start] ?? null, state: lineState(l, w.start, jira, match, field).state })),
      };
    });
    // The percentages' base, as in the calculation: recorded usage + actualized savings, where both are known.
    const T = wk.total?.time, C = wk.total?.caustic;
    if (T?.recordedS != null && T.actualS != null) tot.tRec += T.recordedS + T.actualS;
    if (C?.usedL != null && C.actualL != null) tot.cUsed += C.usedL + C.actualL;
    const withSavings = lines.filter((l) => (l.row?.time?.actualS ?? 0) > 0 || (l.row?.caustic?.actualL ?? 0) > 0).length;
    const v = { ...site, wk, lines, withSavings, unmatched: jira?.phase === "ready" ? unmatchedTasks(site, tasks, matched) : [] };
    let z = zones.find((x) => x.zone === site.zone);
    if (!z) zones.push((z = { zone: site.zone, sites: [] }));
    z.sites.push(v);
  }
  const pct = (a, b) => (b > 0 ? (100 * a) / b : null);
  return {
    week, weekInfo: DATA.weeks.find((w) => w.start === week), weeks: DATA.weeks, trendWeeks, zones,
    totals: {
      time: { recordedS: tot.tRec, actualS: tot.tA, projectedS: tot.tP, notCountedS: tot.tNot, notLines: tot.notLines, actualPct: pct(tot.tA, tot.tRec), projectedPct: pct(tot.tP, tot.tRec) },
      caustic: { usedL: tot.cUsed, actualL: tot.cA, projectedL: tot.cP, notCountedL: tot.cNot, actualPct: pct(tot.cA, tot.cUsed), projectedPct: pct(tot.cP, tot.cUsed) },
    },
    checked: jiraChecks(jira, field),
    // Lines whose Line Task holds the "Include savings" item (ticked or not).
    withItem: zones.flatMap((z) => z.sites.flatMap((x) => x.lines)).filter((l) => l.info && l.info.state !== "none").length,
    jiraRead: jira?.phase === "ready",
  };
}
