// Jira: every AB InBev Line Task (key, status and the "Include savings" field), through the shared connector layer
// (shared/jira.js: the viewer's own Atlassian connector in claude.ai). The one write: ticking or unticking a Line
// Task's "Include savings" item (saveIncludeSavings), on a click on Save in a line's panel.
import { configure, connect, searchAll, call, firstNode, jiraErrorText } from "../shared/jira.js";
import { checklistText } from "../shared/lists/checklist.js";
import { LINES_JQL, SAVINGS_FIELD } from "./config.js";
import { setIncludeSavings } from "./savings.js";

configure({ name: "savings page" });
export { connect, jiraErrorText };

// → [{ id, key, summary, status, statusCategory, epic, savings }] (epic: the deployment's key, the Line Task's parent;
// savings: the field's raw value, or undefined when the field isn't set up).
export async function loadLineTasks() {
  const fields = ["summary", "status", "parent", ...(SAVINGS_FIELD ? [SAVINGS_FIELD] : [])];
  const { nodes } = await searchAll(LINES_JQL, fields, { firstDeadline: false });
  return nodes.map((n) => ({
    id: String(n.id ?? ""),
    key: n.key,
    summary: n.fields?.summary ?? "",
    status: n.fields?.status?.name ?? "",
    statusCategory: n.fields?.status?.statusCategory?.key ?? "",
    epic: n.fields?.parent?.key ?? null,
    savings: SAVINGS_FIELD ? n.fields?.[SAVINGS_FIELD] ?? null : undefined,
  }));
}

// Ticks or unticks the Line Task's "Include savings" item with its start date (`from`), adding it when missing: the
// field is read fresh, that one line changed (js/savings.js → setIncludeSavings), and written back as markdown, as
// the other apps write their checklists. → the field's new text.
export async function saveIncludeSavings(key, { done, from }) {
  const node = firstNode(await call("getJiraIssue", { issueIdOrKey: key, fields: [SAVINGS_FIELD], responseContentFormat: "markdown" }));
  const next = setIncludeSavings(checklistText(node?.fields?.[SAVINGS_FIELD]), { done, from }).trim();
  await call("editJiraIssue", { issueIdOrKey: key, fields: { [SAVINGS_FIELD]: next }, contentFormat: "markdown" });
  return next;
}
