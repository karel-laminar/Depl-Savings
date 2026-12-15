// Does a line's saving count in a given week? Decided by one checklist item on the line's Jira Line Task, in the
// field config.js → SAVINGS_FIELD (a Jira task list, the checklist format of shared/lists/checklist.js):
//   - [x] Include savings (from 2026-12-07)   counted from the week starting on the first Monday on or after 7 Dec
//   - [x] Include savings                     counted in every week
//   - [ ] Include savings (from 2027-01-04)   not counted (yet); the start date is kept
// The date is the day the line starts capturing savings, not the day the item was ticked. An item written before
// 15 Dec 2026 with "(done …)" reads that date as the start date. Pure. Nothing else on the Line Task is looked at.
import { checklistText, ITEM_RE, parseChecklistItem } from "../shared/lists/checklist.js";
import { mondayOf } from "./weeks.js";

export const ITEM_TEXT = "Include savings";
const ITEM = /^include savings\s*(?:\(from (\d{4}-\d{2}-\d{2})\))?\s*$/i;

// The item in the field's text: { line, done, from, due } or null. Several such items: the first one counts.
export function findItem(text) {
  const lines = checklistText(text).split("\n");
  for (let line = 0; line < lines.length; line++) {
    const m = ITEM_RE.exec(lines[line]);
    if (!m) continue;
    const it = parseChecklistItem(m[4]), hit = ITEM.exec(it.action);
    if (hit) return { line, done: m[2] !== " ", from: hit[1] ?? it.doneOn ?? null, due: it.due };
  }
  return null;
}

// The field's value (markdown, HTML or a document, as the connector answers) →
// { state: "none" | "planned" | "included", from: "YYYY-MM-DD" | null, due: "YYYY-MM-DD" | null }.
export function includeSavings(fieldValue) {
  const item = findItem(fieldValue);
  if (!item) return { state: "none", from: null, due: null };
  return { state: item.done ? "included" : "planned", from: item.from, due: item.due };
}

// The first week (its Monday) that counts: the Monday of the done date when it is a Monday, else the next one.
export function firstCountingWeek(info) {
  if (info?.state !== "included" || !info.from) return null;
  const m = mondayOf(info.from);
  if (m === info.from) return m;
  const d = new Date(m + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}

// true when the line's savings count in the week starting on `weekStart` (a Monday, YYYY-MM-DD).
export function countsInWeek(info, weekStart) {
  if (info?.state !== "included") return false;
  const first = firstCountingWeek(info);
  return !first || first <= weekStart;
}

// The field's text with the item ticked or not and its start date (`from`, YYYY-MM-DD, or none): that one line is
// rewritten, or the item added at the top when the field has none; the rest of the field stays as it is.
export function setIncludeSavings(text, { done, from = null }) {
  const raw = checklistText(text), lines = raw === "" ? [] : raw.split("\n");
  const line = `- [${done ? "x" : " "}] ${ITEM_TEXT}${from ? ` (from ${from})` : ""}`;
  const item = findItem(raw);
  if (!item) return [line, ...(raw.trim() ? ["", raw.trim()] : [])].join("\n");
  const indent = /^\s*/.exec(lines[item.line])[0];
  lines[item.line] = indent + line;
  return lines.join("\n");
}
