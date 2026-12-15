// Which Jira Line Task belongs to a mapped line (pure).
// 1. by id: mapping/lines.json → "jira" (the issue's numeric id). This is the rule; it never guesses.
// 2. else by name, as a suggestion shown as such: the Line Task's summary "<line> - AB Inbev <Site>" against the
//    line's name and devices, both reduced to letters and digits ("CIP 25N" = "CIP-25N", "Brewhouse 2" = "Brewhouse2"),
//    a parenthesis in the summary dropped ("Fermentation 1 (CIP 2.5)"). Only a single candidate counts.
export const squash = (s) => String(s ?? "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");

// "CIP 25N - AB Inbev Rosslyn" → { line: "CIP 25N", site: "Rosslyn" }, or null.
export function splitSummary(summary) {
  const m = /^(.*?)\s*-\s*AB\s*Inbev\s+(.+?)\s*$/i.exec(String(summary ?? ""));
  return m ? { line: m[1], site: m[2] } : null;
}

// tasks: [{ id, key, summary, ... }] → for one site's lines: Map(line name → { task, by: "id" | "name" }).
export function matchSite(site, tasks) {
  const out = new Map();
  const byId = new Map(tasks.map((t) => [String(t.id), t]));
  const ofSite = tasks.filter((t) => { const s = splitSummary(t.summary); return s && squash(s.site) === squash(site.name); });
  const taken = new Set(site.lines.filter((l) => l.jira && byId.has(String(l.jira))).map((l) => String(l.jira)));
  for (const l of site.lines) {
    if (l.jira && byId.has(String(l.jira))) { out.set(l.name, { task: byId.get(String(l.jira)), by: "id" }); continue; }
    const names = new Set([l.name, ...(l.devices ?? [])].map(squash));
    const hits = ofSite.filter((t) => !taken.has(String(t.id)) && names.has(squash(splitSummary(t.summary).line)));
    if (hits.length === 1) out.set(l.name, { task: hits[0], by: "name" });
  }
  return out;
}

// The site's Line Tasks that no mapped line took: listed in the panel so a mapping can be fixed.
export function unmatchedTasks(site, tasks, matched) {
  const used = new Set([...matched.values()].map((m) => String(m.task.id)));
  return tasks.filter((t) => { const s = splitSummary(t.summary); return s && squash(s.site) === squash(site.name) && !used.has(String(t.id)); });
}
