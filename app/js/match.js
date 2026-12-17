// Which Jira Line Task belongs to a mapped line (pure). The site's Line Tasks are those whose summary reads
// "<line> - AB Inbev <Site>". Rules, strongest first; each later rule only looks at the Line Tasks still free, and a
// name rule only takes a single candidate (two equally good ones: no match, the panel says so):
//   id       mapping/jira.json (the line's "jira": the issue's numeric id). The rule; it never guesses.
//   name     the line's name or a device, reduced to letters and digits, equals the summary's line part
//            ("CIP 25N" = "CIP-25N"; a parenthesis in the summary dropped: "Fermentation 1 (CIP 2.5)").
//   loose    the same words, in any order, leaving out filler words (FILLER: CIP, Station, Line or L, ...) and reading SV as "small vessel";
//            the summary's parenthesis also counts as a name on its own ("Fermentation Cold (Cold CIP)").
//   partial  one name's words all appear in the other's, and the numbers agree (when both have numbers):
//            "Filtration" ~ "Filtration 1", "CIP Soda" ~ "Soda Quente". Shown as a partial match, to check.
// Matching is a suggestion until the id is pinned in the mapping; tools/review-mapping.mjs lists every result.
const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const squash = (s) => fold(s).replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");

// "CIP 25N - AB Inbev Rosslyn" → { line: "CIP 25N", site: "Rosslyn" }, or null.
export function splitSummary(summary) {
  const m = /^(.*?)\s*-\s*AB\s*Inbev\s+(.+?)\s*$/i.exec(String(summary ?? ""));
  return m ? { line: m[1], site: m[2] } : null;
}

// "l" is "line" as in "CIP140 L1" (= CIP 140-1).
export const FILLER = new Set(["cip", "station", "line", "l", "circuit", "switchboard", "switchboards", "system"]);
const SYNONYMS = { sv: ["small", "vessel"] };
// A name → its words: letters and numbers apart ("CIP0" → cip 0, "Brewhouse2" → brewhouse 2), "#" dropped,
// synonyms spelled out, filler left out. ("SYS1" keeps "sys": only the word "system" is filler.)
export function words(s) {
  const raw = fold(s).replace(/#/g, " ").match(/[a-z]+|[0-9]+[a-z]?/g) ?? [];
  return raw.flatMap((w) => SYNONYMS[w] ?? [w]).filter((w) => !FILLER.has(w));
}
const key = (ws) => [...ws].sort().join(" ");
const nums = (ws) => key(ws.filter((w) => /^[0-9]/.test(w)));
// A summary's line part → the names it can be matched by: without its parenthesis, and the parenthesis alone.
function taskNames(t) {
  const line = splitSummary(t.summary)?.line ?? "";
  const paren = [...line.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
  return [line.replace(/\([^)]*\)/g, " "), ...paren].filter((s) => s.trim());
}
const lineNames = (l) => [l.name, ...(l.devices ?? [])];

const RULES = {
  name: (l, t) => { const a = new Set(lineNames(l).map(squash)); return a.has(squash(splitSummary(t.summary)?.line)); },
  loose: (l, t) => {
    const a = new Set(lineNames(l).map((n) => key(words(n))).filter(Boolean));
    return taskNames(t).some((n) => { const k = key(words(n)); return k && a.has(k); });
  },
  partial: (l, t) => lineNames(l).some((n) => taskNames(t).some((m) => {
    const a = words(n), b = words(m);
    if (!a.length || !b.length) return false;
    if (a.some((w) => /^[0-9]/.test(w)) && b.some((w) => /^[0-9]/.test(w)) && nums(a) !== nums(b)) return false;
    const [small, big] = a.length <= b.length ? [a, b] : [b, a];
    return small.some((w) => !/^[0-9]/.test(w)) && small.every((w) => big.includes(w));
  })),
};
export const MATCH_KINDS = ["id", "name", "loose", "partial"];

export const tasksOfSite = (site, tasks) =>
  tasks.filter((t) => { const s = splitSummary(t.summary); return s && squash(s.site) === squash(site.name); });

// tasks: [{ id, key, summary, ... }] → for one site's lines: Map(line name → { task, by: "id" | "name" | "loose" |
// "partial" }). Lines left out matched nothing; ambiguous(site, tasks) says which had more than one candidate.
export function matchSite(site, tasks) {
  return run(site, tasks).out;
}
// Line name → the Line Tasks that tied for it, for lines left unmatched because of a tie.
export function ambiguous(site, tasks) {
  return run(site, tasks).ties;
}
function run(site, tasks) {
  const out = new Map(), ties = new Map();
  // Pins name the issue's numeric id; which Line Tasks are taken is kept by key (every answer has a key).
  const byId = new Map(tasks.filter((t) => t.id).map((t) => [String(t.id), t]));
  const taken = new Set();
  for (const l of site.lines) {
    if (l.jira && byId.has(String(l.jira))) { out.set(l.name, { task: byId.get(String(l.jira)), by: "id" }); taken.add(byId.get(String(l.jira)).key); }
  }
  const ofSite = tasksOfSite(site, tasks);
  for (const rule of ["name", "loose", "partial"]) {
    const found = [];
    for (const l of site.lines) {
      if (out.has(l.name)) continue;
      const hits = ofSite.filter((t) => !taken.has(t.key) && RULES[rule](l, t));
      if (hits.length === 1) found.push([l, hits[0]]);
      else if (hits.length > 1 && !ties.has(l.name)) ties.set(l.name, hits);
    }
    // A Line Task two lines both found by the same rule goes to neither.
    const count = new Map();
    for (const [, t] of found) count.set(t.key, (count.get(t.key) ?? 0) + 1);
    for (const [l, t] of found) {
      if (count.get(t.key) > 1) { if (!ties.has(l.name)) ties.set(l.name, found.filter(([, u]) => u.key === t.key).map(([, u]) => u)); continue; }
      out.set(l.name, { task: t, by: rule }); taken.add(t.key); ties.delete(l.name);
    }
  }
  for (const name of out.keys()) ties.delete(name);
  return { out, ties };
}

// The site's Line Tasks that no mapped line took: listed in the panel so a mapping can be fixed.
export function unmatchedTasks(site, tasks, matched) {
  const used = new Set([...matched.values()].map((m) => m.task.key));
  return tasksOfSite(site, tasks).filter((t) => !used.has(t.key));
}
