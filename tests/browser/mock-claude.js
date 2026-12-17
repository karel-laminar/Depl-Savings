// Loaded by the browser test before js/main.js: the fake Jira as claude.ai's runtime (Depl-Apps' shared fake-claude.js).
// window.__calls records every call's tool and input (the shared fake's log keeps only the tool and key).
import { installFakeClaude } from "../../shared/tests/fake-claude.js";
import { createFakeJira } from "./fake-jira.js";

const jira = installFakeClaude(createFakeJira);
const callTool = jira.callTool;
window.__calls = [];
jira.callTool = (server, tool, input, opts) => { window.__calls.push({ tool, input: structuredClone(input) }); return callTool(server, tool, input, opts); };
