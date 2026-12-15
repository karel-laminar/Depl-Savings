// Does a line's saving count in a given week? Decided by one checklist item on the line's Jira Line Task, in the
// field config.js → SAVINGS_FIELD (the checklist format of shared/lists/checklist.js):
//   - [ ] Include savings (due 2026-12-20)    planned: not counted yet
//   - [x] Include savings (done 2026-11-27)   counted from the first Monday on or after 27 Nov 2026
//   - [x] Include savings                     counted in every week
// Pure. Nothing else on the Line Task (its status, steps or subtasks) is looked at.
import { checklistText, parseChecklist, applyChecklistOp } from "../shared/lists/checklist.js";
import { mondayOf } from "./weeks.js";

export const ITEM_TEXT = "Include savings";
const norm = (s) => String(s ?? "").trim().toLowerCase();

// The field's value (markdown, HTML or a document, as the connector answers) →
// { state: "none" | "planned" | "included", from: "YYYY-MM-DD" | null, due: "YYYY-MM-DD" | null }.
// "none": the field is empty or has no "Include savings" item. Several such items: the first one counts.
export function includeSavings(fieldValue) {
  const item = parseChecklist(checklistText(fieldValue)).find((i) => norm(i.action) === norm(ITEM_TEXT));
  if (!item) return { state: "none", from: null, due: null };
  if (!item.done) return { state: "planned", from: null, due: item.due };
  return { state: "included", from: item.doneOn, due: item.due };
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

// The field's text with the item ticked (done on `on`, YYYY-MM-DD, or no date) or unticked; the item is added when
// the field has none. Only that one line changes: the rest of the field stays as it is (shared/lists/checklist.js).
export function setIncludeSavings(text, { done, on = null }) {
  const raw = checklistText(text);
  const item = parseChecklist(raw).find((i) => norm(i.action) === norm(ITEM_TEXT));
  if (!item) return applyChecklistOp(raw, { op: "add", item: { action: ITEM_TEXT, doneOn: done ? on || null : null } }).replace(/^- \[ \]/, done ? "- [x]" : "- [ ]");
  return applyChecklistOp(raw, { op: "toggle", line: item.line, ref: item.ref, done: !!done, on: done ? on || null : null });
}
