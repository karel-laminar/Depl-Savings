// The page's HTML from the view model (model.js). Strings only; main.js puts them in the page and handles clicks.
import { STATES } from "./model.js";
import { JIRA_BROWSE, SAVINGS_FIELD, TREND_WEEKS } from "./config.js";
import { themeSwitch } from "../shared/theme.js";
import { esc, MON } from "../shared/util.js";
import { siteReviewUrl } from "../shared/config.js";

export const fmtPct = (v) => (v == null ? "—" : v > 0 && v < 0.05 ? "<0.1%" : `${v.toFixed(1)}%`);
export const fmtHours = (s) => { const m = Math.round((s ?? 0) / 60); return `${Math.floor(m / 60).toLocaleString("en-US")}h ${String(m % 60).padStart(2, "0")}m`; };
export const fmtL = (l) => `${Math.round(l ?? 0).toLocaleString("en-US")} L`;
export const fmtDay = (iso) => (iso ? `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}` : "");
export function fmtRange(w) {
  if (!w) return "";
  const [a, b] = [w.start, w.end];
  return a.slice(5, 7) === b.slice(5, 7) ? `${+a.slice(8, 10)}–${fmtDay(b)} ${b.slice(0, 4)}` : `${fmtDay(a)} – ${fmtDay(b)} ${b.slice(0, 4)}`;
}
const key = (l) => `${l.site}|${l.name}`;

export function pageHtml(vm, ui) {
  return `${headerHtml(vm, ui)}${bannerHtml(vm, ui)}${kpisHtml(vm, ui)}${toolbarHtml(ui)}${gridHtml(vm, ui)}${footHtml()}`;
}

function headerHtml(vm, ui) {
  const weeks = vm.weeks.slice(-8).map((w) =>
    `<button type="button" class="wk" data-week="${w.start}" aria-pressed="${w.start === vm.week}">W${w.week}<span class="sub">${fmtDay(w.start)}</span></button>`).join("");
  const j = ui.jira;
  const jiraTxt = j.phase === "ready" ? `Jira read ${j.at}` : j.phase === "loading" ? "Reading Jira…" : j.phase === "error" ? "Jira not read" : "Jira not connected";
  return `<header class="top">
  <h1>ABI Savings Audit</h1>
  <nav class="weeks" aria-label="Week">${weeks}</nav>
  <span class="period" title="Monday through Sunday">${esc(fmtRange(vm.weekInfo))}</span>
  <div class="tools"><span class="jira-state ${j.phase}">${esc(jiraTxt)}</span><button type="button" class="btn" data-act="refresh"${j.phase === "loading" ? " disabled" : ""}>Refresh</button>${themeSwitch()}</div>
</header>`;
}

function bannerHtml(vm, ui) {
  const j = ui.jira;
  if (vm.checked) {
    if (vm.withItem > 0) return "";
    return `<div class="banner" role="status">No Line Task has the "Include savings" item in its Savings Audit field yet, so no line's savings count. Add <code>- [ ] Include savings</code> (planned) or <code>- [x] Include savings (done YYYY-MM-DD)</code> to a Line Task's Savings Audit.</div>`;
  }
  let msg;
  if (j.phase === "error") msg = `Jira couldn't be read: ${esc(j.error)} Every line is counted until it can.`;
  else if (j.phase === "ready" && !SAVINGS_FIELD) msg = `The "Include savings" field isn't set up yet (<code>app/js/config.js → SAVINGS_FIELD</code>), so every line is counted. Jira keys and statuses are shown.`;
  else if (j.phase === "loading") msg = "Reading the Line Tasks from Jira…";
  else msg = "Not connected to Jira (open this page in claude.ai with the Atlassian connector). Every line is counted.";
  return `<div class="banner" role="status">${msg}</div>`;
}

function delta(now, prev, fmt) {
  if (prev == null) return "";
  const d = now - prev;
  if (Math.abs(d) < 1e-9) return `<span class="delta">= last week</span>`;
  return `<span class="delta">${d > 0 ? "▲" : "▼"} ${fmt(Math.abs(d))} vs last week</span>`;
}

function kpisHtml(vm, ui) {
  const t = vm.totals.time, c = vm.totals.caustic, p = ui.prev;
  const stat = (cls, label, value, sub) => `<div class="stat ${cls}"><span class="lbl">${label}</span><b class="big">${value}</b><span class="small">${sub}</span></div>`;
  const card = (title, note, a, aSub, pr, prSub, total, not, aPct, pPct) => `<section class="kpi">
  <div class="kpi-row"><h2 title="${esc(note)}">${title}</h2>
    ${stat("act", `Actualized${vm.checked ? " · counted" : ""}`, a, aSub)}${stat("prj", "Projected", pr, prSub)}${stat("muted sep", "Total", total, vm.checked ? not : "")}
  </div>
  <div class="bar" aria-hidden="true"><span class="act" style="width:${Math.min(100, aPct ?? 0)}%"></span><span class="prj" style="width:${Math.min(100, pPct ?? 0)}%"></span></div>
  <div class="note">${note}</div>
</section>`;
  return `<div class="kpis">
${card("Time savings", `Recorded cleaning: ${fmtHours(t.recordedS)}`, fmtHours(t.actualS), `${fmtPct(t.actualPct)} ${delta(t.actualS, p?.time.actualS, fmtHours)}`, fmtHours(t.projectedS), fmtPct(t.projectedPct),
    fmtPct((t.actualPct ?? 0) + (t.projectedPct ?? 0)), `Not counted: ${fmtHours(t.notCountedS)}`, t.actualPct, t.projectedPct)}
${card("Caustic savings", "Sites with caustic data in the export only", fmtL(c.actualL), `${fmtPct(c.actualPct)} ${delta(c.actualL, p?.caustic.actualL, fmtL)}`, fmtL(c.projectedL), fmtPct(c.projectedPct),
    fmtPct((c.actualPct ?? 0) + (c.projectedPct ?? 0)), `Not counted: ${fmtL(c.notCountedL)}`, c.actualPct, c.projectedPct)}
</div>`;
}

function toolbarHtml(ui) {
  const f = (id, label) => `<button type="button" class="chip" data-filter="${id}" aria-pressed="${ui.filter === id}">${label}</button>`;
  const legend = ["counts", "later", "planned", "notset", "nojira"].map((s) => `<span><i class="dot st-${s}"></i>${STATES[s].label}</span>`).join("");
  return `<div class="toolbar"><span class="muted">Show</span>${f("all", "All lines")}${f("counted", "Counted")}${f("not", "Not counted")}${f("savings", "With savings")}<span class="grow"></span><span class="legend">${legend}</span></div>`;
}

const show = (l, filter) => filter === "all" || (filter === "counted" ? STATES[l.state].counted : filter === "not" ? !STATES[l.state].counted : (l.row?.time?.actualS ?? 0) > 0 || (l.row?.caustic?.actualL ?? 0) > 0);

function gridHtml(vm, ui) {
  const zones = vm.zones.map((z) => {
    const sites = z.sites.map((s) => siteHtml(s, vm, ui)).join("");
    return `<div class="zone"><div class="zone-name"><span>${esc(z.zone)}</span></div><div class="zone-sites">${sites}</div></div>`;
  }).join("");
  // Every site's lines sit on one row, in as many equal columns as the longest site has lines.
  const cols = Math.max(1, ...vm.zones.flatMap((z) => z.sites.map((s) => s.lines.length + s.unmatched.length)));
  return `<div class="grid" role="region" aria-label="Sites and lines" style="--cols:${cols}">
<div class="grid-head"><span>Zone</span><span>Site · Insights</span><span>Site total<br><b class="act">A</b> <b class="prj">P</b></span><span>Lines · actualized and projected, time (T) and caustic (C)</span></div>
${zones}</div>`;
}

// A Line Task with no Insights line: its name, key and status, linking to Jira.
function ghostHtml(t) {
  const name = t.summary.replace(/\s*-\s*AB\s*Inbev.*$/i, "");
  return `<a class="box ghost" href="${JIRA_BROWSE}${esc(t.key)}" target="_blank" rel="noopener" title="${esc(t.key)} · ${esc(t.status)}: no line in the Insights exports">
  <span class="bname">${esc(name)}</span>
  <span class="gkey">${esc(t.key)}</span><span class="gstatus">${esc(t.status)}</span>
  <span class="badge st-nojira">Not in Insights</span>
</a>`;
}

function siteHtml(s, vm, ui) {
  const st = s.wk.status, tot = s.wk.total;
  const link = s.wk.url ? `<a href="${esc(s.wk.url)}" target="_blank" rel="noopener" class="ext" title="Open in Insights">${esc(s.name)} ↗</a>` : esc(s.name);
  const why = st === "downloaded" ? null : st === "empty_export" ? "Empty export: no washes" : reasonText(s.wk.reason) ?? (st === "not_exported" ? "Not exported" : "No export this week");
  const sub = st === "downloaded" ? `${s.withSavings}/${s.lines.length} lines with savings` : st === "empty_export" ? "Empty export" : st === "not_exported" ? "Not exported" : "No export this week";
  const head = `<div class="site-name">${link}<span class="muted small" title="${esc(why ?? "")}">${esc(sub)}</span></div>
<div class="tbox">${pair("T", tot?.time)}${pair("C", tot?.caustic)}</div>`;
  // The site's Line Tasks that no Insights line matched (Jira read only): shown after the lines, as "not in Insights".
  const ghosts = ui.filter === "all" || ui.filter === "not" ? s.unmatched.map(ghostHtml).join("") : "";
  const lines = s.lines.filter((l) => show(l, ui.filter));
  const open = s.lines.find((l) => key(l) === ui.open);
  // No line in the catalogue: a note (and the Line Tasks Jira has for the site).
  if (!s.lines.length) {
    const inJira = s.unmatched.length ? `In Jira with ${s.unmatched.length} Line Task${s.unmatched.length > 1 ? "s" : ""}, no Insights data yet. ` : "";
    return `<div class="site">${head}<div class="site-note">${esc(inJira + (why ?? "No lines configured."))}</div>${ghosts ? `<div class="lines ghosts">${ghosts}</div>` : ""}</div>`;
  }
  const boxes = lines.map((l) => boxHtml(l, ui)).join("") + ghosts || `<div class="site-note">No line matches the filter.</div>`;
  return `<div class="site">${head}<div class="lines">${boxes}</div>${open ? panelHtml(open, s, vm, ui) : ""}</div>`;
}

const REASONS = { not_listed_in_insights_account: "Not listed in the current Insights account", no_configured_lines: "No lines configured in Insights", configuration_error: "Insights configuration error" };
const reasonText = (r) => (r == null ? null : REASONS[r] ?? (/^[a-z_]+$/.test(r) ? r[0].toUpperCase() + r.slice(1).replace(/_/g, " ") : r));
// A projected % on recorded usage (no actualized figure, so no reference base) is marked with "*".
const prj = (v) => `${fmtPct(v?.projectedPct)}${v?.projectedBase === "usage" ? "*" : ""}`;
const PRJ_USAGE = "* Projected ÷ recorded usage: there is no actualized figure yet (the model isn't deployed), so no reference base.";
// In the boxes a projected % on recorded usage is set in italics (no "*": the boxes are narrow); the panel marks it "*".
const pair = (label, v) => `<div class="pair"><span class="k">${label}</span><b class="act">${fmtPct(v?.actualPct)}</b><b class="prj${v?.projectedBase === "usage" ? " usage" : ""}"${v?.projectedBase === "usage" ? ` title="${esc(PRJ_USAGE.replace("* ", ""))}"` : ""}>${fmtPct(v?.projectedPct)}</b></div>`;

// The line's stage: its Line Task's Jira status, coloured by status category (blank when there is none).
const stageHtml = (l) => {
  const t = l.match?.task;
  return `<span class="stage${t ? ` cat-${esc(t.statusCategory || "new")}` : ""}" title="${t ? `${esc(t.key)}: ${esc(t.status)}` : ""}">${t ? esc(t.status) : "&nbsp;"}</span>`;
};

function boxHtml(l, ui) {
  const open = ui.open === key(l);
  const none = '<i class="none"></i>'.repeat(TREND_WEEKS);
  // No data this week (no source records, or the site wasn't exported): the name and "no data", nothing else.
  if (!l.data) {
    const why = l.row?.state === "not_exported" ? "The site wasn't exported this week" : "No source records this week";
    return `<button type="button" class="box nodata${open ? " open" : ""}" data-open="${esc(key(l))}" aria-expanded="${open}" title="${esc(why)}">
  <span class="bname" title="${esc(l.name)}">${esc(l.name)}</span>
  ${stageHtml(l)}
  <span class="spark" aria-hidden="true">${none}</span>
  <span class="badge nodata">no data</span>
</button>`;
  }
  const max = Math.max(1, ...l.trend.map((t) => t.row?.time?.actualPct ?? 0));
  const pad = '<i class="none"></i>'.repeat(Math.max(0, TREND_WEEKS - l.trend.length));
  const spark = pad + l.trend.map((t) => (t.row?.time?.actualPct == null ? '<i class="none"></i>'
    : `<i class="${STATES[t.state].counted ? "on" : "off"}" style="height:${2 + Math.round(10 * t.row.time.actualPct / max)}px" title="W${t.week.week}: ${fmtPct(t.row.time.actualPct)}"></i>`)).join("");
  return `<button type="button" class="box st-${l.state}${open ? " open" : ""}" data-open="${esc(key(l))}" aria-expanded="${open}">
  <span class="bname" title="${esc(l.name)}">${esc(l.name)}</span>
  ${stageHtml(l)}
  ${pair("T", l.row?.time)}${pair("C", l.row?.caustic)}
  <span class="spark" aria-hidden="true">${spark}</span>
  <span class="badge st-${l.state}" title="${esc(badgeText(l))}">${esc(badgeText(l))}</span>
</button>`;
}

function badgeText(l) {
  if (l.state === "later") return `From ${fmtDay(l.first)}`;
  if (l.state === "planned" && l.info?.from) return `Planned ${fmtDay(l.info.from)}`;
  return { unchecked: "Not checked", nojira: "No Jira" }[l.state] ?? STATES[l.state].label; // short: the boxes are narrow
}

function panelHtml(l, s, vm, ui) {
  const rows = [...l.trend].reverse().map((t) => {
    const r = t.row;
    return `<tr${STATES[t.state].counted ? "" : ' class="off"'}><td>W${t.week.week} · ${esc(fmtRange(t.week))}</td><td>${r ? r.washes : "—"}</td><td>${r?.time?.recordedS != null ? fmtHours(r.time.recordedS) : "—"}</td>
<td class="act">${fmtPct(r?.time?.actualPct)}</td><td class="prj">${prj(r?.time)}</td><td class="act">${fmtPct(r?.caustic?.actualPct)}</td><td class="prj">${prj(r?.caustic)}</td>
<td><span class="badge st-${t.state}">${esc(STATES[t.state].label)}</span></td></tr>`;
  }).join("");
  const m = l.match;
  const jira = !vm.jiraRead ? `<p class="muted">Jira hasn't been read (see the note at the top).</p>` : m
    ? `<p><a href="${JIRA_BROWSE}${esc(m.task.key)}" target="_blank" rel="noopener">${esc(m.task.key)}</a> · ${esc(m.task.summary)}</p>
<p><span class="pill">${esc(m.task.status)}</span>${m.task.epic ? ` · <a href="${esc(siteReviewUrl(m.task.epic))}" target="_blank" rel="noopener" title="${esc(m.task.epic)} in Laminar Site Review">Site Review ↗</a>` : ""}</p>
<div class="verdict st-${l.state}"><div class="eyebrow">Savings count?</div><div class="v">${esc(verdict(l))}</div><div class="small">${esc(reason(l))}</div>${vm.checked ? incEditHtml(l, m.task, ui) : ""}</div>`
    : `<div class="verdict st-nojira"><div class="eyebrow">Savings count?</div><div class="v">${vm.checked ? "No: no Line Task" : "No Line Task found"}</div><div class="small">${l.ties.length ? `More than one Line Task fits: ${esc(l.ties.map((t) => t.key).join(", "))}.` : `No Line Task at ${esc(s.name)} has a name close to "${esc(l.name)}".`} Pin the Line Task's issue id to this line in mapping/jira.json.</div></div>
${s.unmatched.length ? `<p class="small muted">${s.name}'s Line Tasks not matched to a line: ${s.unmatched.map((t) => `<a href="${JIRA_BROWSE}${esc(t.key)}" target="_blank" rel="noopener" title="issue id ${esc(t.id)}">${esc(t.key)}</a> ${esc(t.summary.replace(/\s*-\s*AB\s*Inbev.*$/i, ""))} (id ${esc(t.id)})`).join(" · ")}</p>` : ""}`;
  return `<div class="panel" role="region" aria-label="${esc(l.name)}">
<div class="p-main">
  <div class="eyebrow">${esc(s.name)} · line</div><h3>${esc(l.name)}</h3>
  <p class="small muted">${l.deviceId ? `Device ID ${esc(l.deviceId)}` : `<span class="pill warn">not in config/sites.json</span>`}${l.devices.length ? ` · Insights names: ${esc(l.devices.join(", "))}` : ""}${l.row?.url ? ` · <a href="${esc(l.row.url)}" target="_blank" rel="noopener">Insights ↗</a>` : ""}${l.data ? "" : ` · <span class="pill">no data this week</span>`}</p>
  <table class="wk-table"><thead><tr><th>Week</th><th>Washes</th><th>Cleaning</th><th class="act">Time A</th><th class="prj">Time P</th><th class="act">Caustic A</th><th class="prj">Caustic P</th><th>Jira</th></tr></thead><tbody>${rows}</tbody></table>
  <p class="small muted">Greyed weeks don't count in the totals. Percentages: savings ÷ (recorded + actualized), from scripts/savings.py. ${esc(PRJ_USAGE)} In the line boxes it is set in italics.</p>
</div>
<div class="p-side"><h4>Jira</h4>${jira}</div>
<button type="button" class="p-close" data-act="close" aria-label="Close" title="Close (Esc)">×</button>
</div>`;
}

// Tick or untick "Include savings" on the Line Task, with the date the line starts capturing savings (counted from
// the week starting on the first Monday on or after it; none: every week). Save writes it to Jira.
function incEditHtml(l, task, ui) {
  const on = l.info?.state === "included";
  const sv = ui.saving?.key === task.key ? ui.saving : null;
  const msg = !sv ? "" : sv.phase === "saving" ? "Saving…" : sv.phase === "saved" ? "Saved in Jira." : `Not saved: ${sv.error}`;
  return `<div class="inc" data-inc-for="${esc(task.key)}">
  <label class="inc-check"><input type="checkbox" data-inc-done${on ? " checked" : ""}> Include savings</label>
  <label class="inc-date">from <input type="date" data-inc-from value="${esc(l.info?.from ?? "")}" title="The date the line starts capturing savings: it counts from the week starting on the first Monday on or after it. Empty: every week."></label>
  <button type="button" class="btn primary" data-act="save-inc" data-key="${esc(task.key)}"${sv?.phase === "saving" ? " disabled" : ""}>Save</button>
  ${msg ? `<span class="inc-msg ${sv.phase}">${esc(msg)}</span>` : ""}
  <div class="small muted">Counts from the week starting on the first Monday on or after the date; no date: every week.${l.state === "notset" ? " Not on the Line Task yet: Save adds it." : ""}</div>
</div>`;
}

function verdict(l) {
  return { counts: "Yes", later: `From ${fmtDay(l.first)}`, planned: "Not yet", notset: "No", nojira: "No", unchecked: "Not checked" }[l.state];
}
function reason(l) {
  switch (l.state) {
    case "counts": return l.info?.from ? `Ticked, from ${fmtDay(l.info.from)}: counted from the week of ${fmtDay(l.first)}.` : `Ticked, with no start date: every week counts.`;
    case "later": return `Ticked, from ${fmtDay(l.info.from)}: counted from the week of ${fmtDay(l.first)}.`;
    case "planned": return `"Include savings" is on the Line Task but not ticked${l.info?.from ? ` (start ${fmtDay(l.info.from)})` : ""}.`;
    case "notset": return `The Line Task has no "Include savings" item.`;
    case "unchecked": return `"Include savings" isn't read yet (see the note at the top): counted for now.`;
    default: return "";
  }
}

function footHtml() {
  return `<footer class="foot muted small">Figures from scripts/savings.py over the weekly Insights Summary exports in Depl-Savings; lines as in config/sites.json. A line's savings count when its Jira Line Task has "Include savings" ticked, from the week of its start date (a date mid-week: from the next Monday).</footer>`;
}
