// This page's fake Jira for the browser test: synthetic Line Tasks (no real Jira data) on Depl-Apps' shared fake of the
// Atlassian MCP connector (shared/tests/fake-connector.js: both interfaces, custom fields by label, the tools' input
// schemas, writes). Only the seed and the search live here.
import { createFakeConnector } from "../../shared/tests/fake-connector.js";

const AUDIT = "customfield_11823";
const status = (name, cat) => ({ name, statusCategory: { key: cat } });
const task = (id, key, summary, st, epic, audit) => ({ id, key, fields: {
  summary, status: st, parent: { key: epic }, issuetype: { id: "11386" }, ...(audit != null ? { [AUDIT]: audit } : {}),
} });
const SEED = [
  task("900001", "DE-90001", "GPA Hot CIP Line 3 - AB Inbev Alrode", status("Operational", "done"), "DE-90100", "- [x] Include savings (done 2026-12-01)"),
  task("900002", "DE-90002", "Some other line - AB Inbev Alrode", status("Installation", "indeterminate"), "DE-90100"),
  task("900003", "DE-90003", "Brewhouse - AB Inbev Mysore", status("Validation", "indeterminate"), "DE-90200"),
];

export function createFakeJira(options = {}) {
  const db = { byKey: new Map(SEED.map((i) => [i.key, structuredClone(i)])), docs: new Map() };
  return createFakeConnector({
    db, options, labels: { [AUDIT]: "Savings Audit" },
    search: (input) => (/issuetype = 11386/.test(input.jql) ? [...db.byKey.values()] : []),
  });
}
