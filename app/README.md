# ABI Savings Audit

A page over the calculated weekly savings in this repository: every AB InBev site and line, with actualized and
projected time and caustic savings, week over week. Click a line to fold open its weeks and its Jira Line Task. A
line's savings only count in the totals when its Line Task has **Include savings** ticked.

It runs as a **claude.ai Artifact** and reads Jira through each viewer's own **Atlassian MCP** connector (its one write: a
line's "Include savings", below),
with the connector layer of the shared core in [Depl-Apps](https://github.com/karel-laminar/Depl-Apps)
(`vendor/depl-apps`, a Git submodule; `app/shared` links to its `apps/shared`). Plain HTML, CSS and ES modules.

## Where the figures come from

The page calculates nothing. `node tools/build.mjs` reads the calculated weeks,
`data/processed/_weekly/*/abi__*__savings.json` (written by `scripts/savings.py`, the one calculation in this
repository: see `docs/CALCULATIONS.md`), and `mapping/jira.json`, and writes `app/js/data.js`. Don't edit it: rebuild.
Unknown amounts stay null and show "—"; they are never zero.

| In a line box | From the calculation |
| --- | --- |
| T / C, green | the actualized reference % (savings ÷ (usage + actualized)) |
| T / C, purple | the projected reference %; with no actualized figure (model not deployed) and projected savings above zero, projected ÷ recorded usage, marked `*` |
| `T — —` | data, but no actualized and no projected savings |
| **no data** | no source records this week (`no_records`), or the site wasn't exported (`not_exported`) |

Lines are the calculation's catalogue (`config/sites.json`), so a site that wasn't exported still shows its lines,
as "no data". Totals sum the known amounts of counted lines; the base is recorded usage + actualized of the sites
where both are known.

## Lines and their Jira Line Tasks: mapping/jira.json

The page finds each line's Line Task itself (`js/match.js`) and says how, in the panel:

- **matched by name**: the same name, ignoring case and punctuation ("CIP 25N - AB Inbev Rosslyn" = `cip-25N`);
- **matched loosely**: the same words in any order, leaving out CIP, Station, Line, Circuit, Switchboards and System,
  and reading SV as "small vessel" (`BBT-Vessel-CIP-1` = "BBT Vessel 1"); a summary's parenthesis also counts as a
  name ("Fermentation Cold (Cold CIP)" = `Cold CIP Line`);
- **partial match: check**: one name's words all appear in the other's and the numbers agree (`Filtration` ~
  "Filtration 1").

Only a single candidate is taken; with none or several, the panel says so and lists the site's free Line Tasks.
A match confirmed by hand is pinned in `mapping/jira.json` (site id → line name → the Line Task's numeric issue id)
and needs no matching. `node tools/review-mapping.mjs tasks.json` prints every site's lines with the Line Task each
found and how, and the leftovers on both sides; `--pins` prints the ids to pin. `tasks.json` is the page's Jira search
(`[{id, key, summary, status}]`), read-only and not committed.

A site's Line Tasks that no line matched show after its lines as dashed "Not in Insights" boxes linking to Jira; a
site with Line Tasks but no lines says "In Jira with n Line Tasks, no Insights data yet".

## Does a line's saving count? The "Include savings" item

One checklist item on the Line Task, in the field `js/config.js → SAVINGS_FIELD` (`js/savings.js`):

The date is the day the line **starts capturing savings** (not the day it was ticked). Weeks run Monday to Sunday,
so a line counts from the week starting on the first Monday on or after its start date.

| On the Line Task | In the grid | In the totals |
| --- | --- | --- |
| `- [x] Include savings (from 2026-12-10)` | Counts from the week of 14 Dec; before: "From 14 Dec" | from that week |
| `- [x] Include savings` (no date) | Counts | every week |
| `- [ ] Include savings (from 2027-01-04)` | Planned 4 Jan (not ticked yet) | not counted |
| `- [ ] Include savings` | Planned | not counted |
| no such item | Not included | not counted |
| no Line Task for the line | No Jira line | not counted |

An item written before 15 Dec 2026 as `(done 2026-11-27)` reads that date as its start date.

### The field

**Savings Audit** (`customfield_11823`, a Paragraph field on the Line Task), set in `js/config.js → SAVINGS_FIELD`.
It holds the one item above in the shared checklist format (`shared/lists/checklist.js`): ISO days, `(due …)`
while planned, `(done …)` once ticked; other lines in the field are ignored. Not the description (other apps
prepend dated remarks to it) and not "Savings Target" (`customfield_11096`, the target percentage). While no Line
Task holds the item, nothing counts and the page says so.

**In the app:** a line's panel has the item's tick and its start date ("from"); Save reads the field
fresh, changes that one line (or adds the item) and writes it back as markdown, as the other apps write their
checklists. Each grid box shows the line's stage: its Line Task's Jira status.

Until `SAVINGS_FIELD` is set, or when Jira can't be read, every line is counted and the page says so. Nothing else
on the Line Task (status, steps) is looked at.

## Adding a week

1. Collect and calculate the week with `scripts/savings.py` (see the repository README).
2. `node tools/build.mjs`, then `npm test`.
3. Commit `app/js/data.js` with the week, and republish.

## Tests

- `npm test`: the "Include savings" item and week rule, matching, the totals.
- `node tests/browser.cjs [folder]`: the page in Chromium on both connector interfaces, against Depl-Apps' shared
  fake of the Atlassian connector (`shared/tests/fake-connector.js`, which refuses input the real tools refuse) with
  this page's synthetic seed (`tests/browser/fake-jira.js`); screenshots into the folder when given. Needs Playwright.

## Publishing

Multi-file artifact: `node tools/publish-files.mjs` lists the files (`index.html`, `styles.css`, `js/…` and `shared/…`
from the submodule). Capability: `mcp` → server `Atlassian MCP`, tools `searchJiraIssuesUsingJql` (the Line Tasks),
`getJiraIssue` and `editJiraIssue` (the "Include savings" Save).
Only the shared modules the app imports are published. The page carries the savings figures: keep the artifact
shared with the team only.

Published (shared with the organization): https://claude.ai/artifact/4SwagYMJycLHKzoHc7HvqG (slug `1beaa594-425e-4318-a12e-e4737dbbe523`).
Republish with the same file list and that slug; the `mcp` declaration carries over.

## Shared core

From Depl-Apps' shared core (`apps/shared`) the page uses `jira.js` (the connector layer), `lists/checklist.js` (the
checklist format), `config.js` (`siteReviewUrl`, the link to a line's deployment in Laminar Site Review), `util.js`
(`esc`, `MON`, `addDays`), `theme.js` and `styles/tokens.css`; its tests use `tests/fake-connector.js` and
`tests/fake-claude.js`. Line Tasks are told apart by key; pins in `mapping/jira.json` name the numeric issue id.

`vendor/depl-apps` is pinned to one Depl-Apps commit (since 17 Dec 2026: `f852c45`). Depl-Apps logs each shared
change in `apps/shared/CHANGELOG.md`: read it when taking a newer pin. To take newer shared code:
`git -C vendor/depl-apps fetch origin main && git -C vendor/depl-apps checkout origin/main`, run the tests, commit the
new pin. Never copy a shared module into `app/`. Clone with `git clone --recurse-submodules` (or run
`git submodule update --init`); on Windows enable `core.symlinks` for `app/shared`.
