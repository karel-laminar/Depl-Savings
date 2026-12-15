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
      if (row?.time) { if (counted) { tot.tA += row.time.actualS; tot.tP += row.time.projectedS; } else { tot.tNot += row.time.actualS; if (row.time.actualS > 0) tot.notLines++; } }
      if (row?.caustic) { if (counted) { tot.cA += row.caustic.actualL; tot.cP += row.caustic.projectedL; } else tot.cNot += row.caustic.actualL; }
      return {
        site: site.id, name: l.name, devices: l.devices, dose: l.dose, review: l.review, row, match, ties: ties.get(l.name) ?? [], ...st,
        trend: trendWeeks.map((w) => ({ week: w, row: l.weeks[w.start] ?? null, state: lineState(l, w.start, jira, match, field).state })),
      };
    });
    if (wk.total?.time) tot.tRec += wk.total.time.recordedS + wk.total.time.actualS;
    if (wk.total?.caustic) tot.cUsed += wk.total.caustic.usedL + wk.total.caustic.actualL;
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
