// Reading Jira: every AB InBev Line Task (key, status and the "Include savings" field), through the shared connector
// layer (shared/jira.js: the viewer's own Atlassian connector in claude.ai). Read-only: this page never writes to Jira.
import { configure, connect, searchAll, jiraErrorText } from "../shared/jira.js";
import { LINES_JQL, SAVINGS_FIELD } from "./config.js";

configure({ name: "savings page" });
export { connect, jiraErrorText };

// → [{ id, key, summary, status, statusCategory, savings }] (savings: the field's raw value, or undefined when the
// field isn't set up).
export async function loadLineTasks() {
  const fields = ["summary", "status", ...(SAVINGS_FIELD ? [SAVINGS_FIELD] : [])];
  const { nodes } = await searchAll(LINES_JQL, fields, { firstDeadline: false });
  return nodes.map((n) => ({
    id: String(n.id ?? ""),
    key: n.key,
    summary: n.fields?.summary ?? "",
    status: n.fields?.status?.name ?? "",
    statusCategory: n.fields?.status?.statusCategory?.key ?? "",
    savings: SAVINGS_FIELD ? n.fields?.[SAVINGS_FIELD] ?? null : undefined,
  }));
}
