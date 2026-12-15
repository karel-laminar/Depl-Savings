// The app's own settings. Shared Jira ids (the connector, the cloud) come from the shared core: shared/config.js.

// The Line Task's checklist field that holds the "Include savings" item (js/savings.js). null until it is known:
// the page then reads Jira for the line's key and status only, and says that the field isn't set up.
export const SAVINGS_FIELD = null; // e.g. "customfield_11830"

export const LINE_TASK_TYPE = "11386"; // "Line Task" in project DE: one per physical line, child of the site's epic
// Every AB InBev Line Task (summary "<line> - AB Inbev <Site>").
export const LINES_JQL = `project = DE AND issuetype = ${LINE_TASK_TYPE} AND summary ~ "AB Inbev" ORDER BY key`;
export const JIRA_BROWSE = "https://runlaminar.atlassian.net/browse/";

export const TREND_WEEKS = 6; // weeks in a line box's trend and the panel's table
