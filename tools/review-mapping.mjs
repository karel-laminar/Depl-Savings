#!/usr/bin/env node
// Reviews the line ↔ Jira Line Task mapping: runs the page's matching (app/js/match.js) over every site and prints,
// in Markdown, what matched and how, which lines and Line Tasks are left over, and which sites only one side has.
// Input: the Line Tasks as JSON, [{ id, key, summary, status }], from a read-only search with the page's JQL
// (app/js/config.js → LINES_JQL). It is not committed: Jira data stays out of the repository.
//   node tools/review-mapping.mjs tasks.json > review.md
//   node tools/review-mapping.mjs tasks.json --pins     the "jira" ids the matches would pin, as JSON
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matchSite, ambiguous, unmatchedTasks, splitSummary, squash } from "../app/js/match.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2];
if (!file) { console.error("usage: node tools/review-mapping.mjs tasks.json [--pins]"); process.exit(2); }
const tasks = JSON.parse(fs.readFileSync(file, "utf8"));
const mapping = JSON.parse(fs.readFileSync(path.join(ROOT, "mapping", "lines.json"), "utf8"));
const { DATA } = await import(path.join(ROOT, "app", "js", "data.js"));

const sites = DATA.sites.map((s) => ({ id: s.id, name: s.name, lines: mapping.sites[s.id]?.lines ?? [] }));
const label = { id: "pinned id", name: "same name", loose: "loose", partial: "partial: check" };
const t = (x) => `${x.key} ${splitSummary(x.summary)?.line ?? x.summary} (${x.id}, ${x.status})`;

if (process.argv.includes("--pins")) {
  const pins = {};
  for (const s of sites) for (const [line, m] of matchSite(s, tasks)) (pins[s.id] ??= {})[line] = { jira: m.task.id, key: m.task.key, by: m.by };
  console.log(JSON.stringify(pins, null, 2));
  process.exit(0);
}

const out = [], totals = { name: 0, loose: 0, partial: 0, id: 0, none: 0, spare: 0 };
out.push("# Line ↔ Line Task mapping review", "");
const jiraSites = new Map();
for (const x of tasks) { const s = splitSummary(x.summary); if (s) jiraSites.set(squash(s.site), s.site); }

for (const s of sites.filter((s) => s.lines.length)) {
  const m = matchSite(s, tasks), ties = ambiguous(s, tasks), spare = unmatchedTasks(s, tasks, m);
  out.push(`## ${s.name}`, "", "| Insights line | Line Task | Match |", "| --- | --- | --- |");
  for (const l of s.lines) {
    const hit = m.get(l.name);
    if (hit) { totals[hit.by]++; out.push(`| ${l.name} | ${t(hit.task)} | ${label[hit.by]} |`); }
    else { totals.none++; out.push(`| ${l.name} | — | ${ties.has(l.name) ? `tie: ${ties.get(l.name).map((x) => x.key).join(", ")}` : "no candidate"} |`); }
  }
  for (const x of spare) { totals.spare++; out.push(`| — | ${t(x)} | no Insights line |`); }
  out.push("");
}

const dataSites = new Set(sites.map((s) => squash(s.name)));
const noData = [...jiraSites].filter(([k]) => !dataSites.has(k)).map(([, n]) => n);
const noLines = sites.filter((s) => !s.lines.length).map((s) => `${s.name}${jiraSites.has(squash(s.name)) ? " (has Line Tasks)" : ""}`);
out.push("## Sites", "", `- In Jira, not in the Insights exports: ${noData.join(", ") || "none"}`,
  `- In the exports without lines this week (not exported or empty): ${noLines.join(", ") || "none"}`, "");
out.push("## Totals", "", `Same name ${totals.name} · loose ${totals.loose} · partial ${totals.partial} · pinned ${totals.id} · `
  + `lines without a Line Task ${totals.none} · Line Tasks without a line ${totals.spare}`);
console.log(out.join("\n"));
