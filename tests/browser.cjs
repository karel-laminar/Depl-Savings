#!/usr/bin/env node
// The page in a real browser, against a fake Atlassian connector (synthetic Line Tasks, no real Jira data):
// it loads without errors, shows the grid, reads Jira, folds a line open with its Line Task, and saves screenshots.
//   node tests/browser.cjs [screenshot folder]
// Needs Playwright with Chromium (npm i -g playwright, or the one already installed).
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert/strict");

const ROOT = path.join(__dirname, "..", "app");
const OUT = process.argv[2] ?? null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = http.createServer((q, r) => {
  let p = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]));
  if (p.endsWith(path.sep)) p += "index.html";
  fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": TYPES[path.extname(p)] ?? "text/plain" }); r.end(b); });
});

// The fake connector: one search answer in the connector's 29 Oct 2026 shape, wrapped as claude.ai's mcp capability
// answers ({ payload }).
const FAKE = `window.claude = { use: async (cap) => cap !== "mcp" ? null : ({
  callTool: async (server, tool, input) => {
    window.__calls = (window.__calls ?? []).concat([{ tool, input }]);
    window.__field ??= "- [x] Include savings (done 2026-12-01)";
    if (tool === "getJiraIssue") return { payload: { data: { key: input.issueIdOrKey, fields: { customFields: { "Savings Audit": { id: "customfield_11823", value: window.__field } } } } } };
    if (tool === "editJiraIssue") { window.__field = input.fields.customfield_11823; return { payload: { data: { key: input.issueIdOrKey, fields: {} } } }; }
    if (tool !== "searchJiraIssuesUsingJql") throw { code: "tool_error", message: "unexpected tool " + tool };
    return { payload: { data: { isLast: true, issues: [
      { id: "900001", key: "DE-90001", fields: { summary: "GPA Hot CIP Line 3 - AB Inbev Alrode", status: { name: "Operational", statusCategory: { key: "done" } },
        customFields: { "Savings Audit": { id: "customfield_11823", value: window.__field ?? "- [x] Include savings (done 2026-12-01)" } } } },
      { id: "900002", key: "DE-90002", fields: { summary: "Some other line - AB Inbev Alrode", status: { name: "Installation", statusCategory: { key: "indeterminate" } } } },
      { id: "900003", key: "DE-90003", fields: { summary: "Brewhouse - AB Inbev Mysore", status: { name: "Validation", statusCategory: { key: "indeterminate" } } } },
    ] } } };
  },
}) };`;

(async () => {
  await new Promise((ok) => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: "" }));
  await page.addInitScript(FAKE);
  try {
    await page.goto(url);
    await page.waitForSelector(".jira-state.ready");
    assert.match(await page.textContent(".top h1"), /ABI Savings Audit/);
    assert.equal(await page.locator(".site").count(), 23, "every site in the manifest");
    assert.equal(await page.locator(".banner").count(), 0, "a Line Task holds the item: no banner");
    const calls = await page.evaluate(() => window.__calls);
    assert.equal(calls.length, 1);
    assert.match(calls[0].input.jql, /issuetype = 11386/);
    assert.ok(calls[0].input.fields.includes("customfield_11823"), "reads Savings Audit");
    assert.match(await page.textContent('[data-open="alrode|GPA-Hot-CIP-Line-3"]'), /Counts/);
    assert.match(await page.textContent('[data-open="alrode|GPA-Hot-CIP-Line-2"]'), /No Jira/, "no Line Task for this line in the fake");
    assert.match(await page.textContent('a.ghost[href$="DE-90002"]'), /Not in Insights/, "a Line Task without an Insights line");
    assert.match(await page.locator(".site", { hasText: "Mysore" }).textContent(), /In Jira with 1 Line Task, no Insights data yet/);
    if (OUT) await page.screenshot({ path: path.join(OUT, "grid.png") });
    // Every site's lines on one row, nothing cut off sideways, at a wide and a narrower window.
    for (const width of [1440, 1100]) {
      await page.setViewportSize({ width, height: 1000 });
      const bad = await page.evaluate(() => [...document.querySelectorAll(".lines")].filter((el) => {
        const tops = new Set([...el.querySelectorAll(".box")].map((b) => b.offsetTop));
        return tops.size > 1 || el.scrollWidth > el.clientWidth + 1;
      }).length);
      assert.equal(bad, 0, `lines on one row at ${width}px`);
      if (OUT && width === 1100) await page.screenshot({ path: path.join(OUT, "grid-1100.png") });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.click('[data-open="alrode|GPA-Hot-CIP-Line-3"]');
    const panel = page.locator(".panel");
    assert.match(await panel.textContent(), /DE-90001/);
    assert.match(await page.textContent('[data-open="alrode|GPA-Hot-CIP-Line-3"] .stage'), /Operational/, "the Jira stage on the box");
    assert.match(await panel.textContent(), /9\.4%/);
    if (OUT) await panel.screenshot({ path: path.join(OUT, "panel.png") });

    // Untick "Include savings" and save: one read, one write of that line only; the box no longer counts.
    await page.uncheck(".panel [data-inc-done]");
    await page.click('.panel [data-act="save-inc"]');
    await page.waitForSelector(".inc-msg.saved");
    const writes = (await page.evaluate(() => window.__calls)).filter((c) => c.tool === "editJiraIssue");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].input.fields.customfield_11823, "- [ ] Include savings (from 2026-12-01)", "unticked, the start date kept");
    assert.equal(writes[0].input.contentFormat, "markdown");
    assert.match(await page.textContent('[data-open="alrode|GPA-Hot-CIP-Line-3"]'), /Planned/);
    // Tick it again, counting from 7 Dec
    await page.check(".panel [data-inc-done]");
    await page.fill(".panel [data-inc-from]", "2026-12-07");
    await page.click('.panel [data-act="save-inc"]');
    await page.waitForFunction(() => window.__field === "- [x] Include savings (from 2026-12-07)");
    assert.match(await page.textContent('[data-open="alrode|GPA-Hot-CIP-Line-3"]'), /Counts/);
    await page.click(".panel .p-close");
    assert.equal(await page.locator(".panel").count(), 0, "× closes the panel");

    await page.click('[data-open="alrode|BBT-Vessel-CIP-1"]');
    assert.match(await page.locator(".panel").textContent(), /DE-90002/, "unmatched Line Tasks are listed for the mapping");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".panel").count(), 0);

    await page.click('[data-filter="savings"]');
    assert.ok((await page.locator(".box").count()) < 100);
    assert.deepEqual(errors, []);
    console.log("browser test passed");
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
