#!/usr/bin/env node
// The page in a real browser, against Depl-Apps' shared fake of the Atlassian connector with synthetic Line Tasks
// (tests/browser/fake-jira.js; no real Jira data), on both connector interfaces: it loads without errors, shows the
// grid, reads Jira, folds a line open with its Line Task, ticks and unticks "Include savings", and saves screenshots.
//   node tests/browser.cjs [screenshot folder]
// Needs Playwright with Chromium (npm i -g playwright, or the one already installed).
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert/strict");

const ROOT = path.join(__dirname, "..", "app");
const OUT = process.argv[2] ?? null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
// The app as published, plus the test's fake: /__test/… from tests/browser, put in the page before js/main.js (module
// scripts run in document order). The fake connector itself is Depl-Apps' (app/shared/tests, never published).
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split("?")[0]);
  let p = u.startsWith("/__test/") ? path.join(__dirname, "browser", u.slice(8)) : path.join(ROOT, u);
  if (p.endsWith(path.sep)) p += "index.html";
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    if (p === path.join(ROOT, "index.html")) b = String(b).replace('<script type="module" src="js/main.js">', '<script type="module" src="__test/mock-claude.js"></script>\n<script type="module" src="js/main.js">');
    r.writeHead(200, { "content-type": TYPES[path.extname(p)] ?? "text/plain" }); r.end(b);
  });
});
// Both interfaces the Atlassian connector has used (shared/jira.js → INTERFACES), as Depl-Apps' apps test.
const IFACES = ["2026-10-29", "2026-10-22"];

(async () => {
  await new Promise((ok) => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  try {
    for (const iface of IFACES) await run(browser, url, iface, iface === IFACES[0] ? OUT : null);
    console.log(`browser test passed (connector interfaces ${IFACES.join(", ")})`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

async function run(browser, url, iface, OUT) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: "" }));
  await page.addInitScript((i) => { window.FAKE_IFACE = i; }, iface);
  const audit = () => page.evaluate(() => window.fakeJira.db.byKey.get("DE-90001").fields.customfield_11823);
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
    assert.match(await panel.locator('a[href*="FSMh5oMtEohuKGK9ke3efN#DE-90100"]').textContent(), /Site Review/, "the deployment in Site Review");
    if (OUT) await panel.screenshot({ path: path.join(OUT, "panel.png") });

    // Untick "Include savings" and save: one read, one write of that line only; the box no longer counts.
    await page.uncheck(".panel [data-inc-done]");
    await page.click('.panel [data-act="save-inc"]');
    await page.waitForSelector(".inc-msg.saved");
    const writes = (await page.evaluate(() => window.__calls)).filter((c) => c.tool === "editJiraIssue");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].input.fields.customfield_11823, "- [ ] Include savings (from 2026-12-01)", "unticked, the start date kept");
    assert.equal(writes[0].input.contentFormat, "markdown");
    assert.equal(await audit(), "- [ ] Include savings (from 2026-12-01)", "what the fake Jira now holds");
    assert.match(await page.textContent('[data-open="alrode|GPA-Hot-CIP-Line-3"]'), /Planned/);
    // Tick it again, counting from 7 Dec
    await page.check(".panel [data-inc-done]");
    await page.fill(".panel [data-inc-from]", "2026-12-07");
    await page.click('.panel [data-act="save-inc"]');
    await page.waitForFunction(() => window.fakeJira.db.byKey.get("DE-90001").fields.customfield_11823 === "- [x] Include savings (from 2026-12-07)");
    assert.equal((await page.evaluate(() => window.fakeJira.writes)).length, 2, "two saves, two writes");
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
  } catch (e) {
    e.message = `[${iface}] ${e.message}`;
    throw e;
  } finally {
    await page.close();
  }
}
