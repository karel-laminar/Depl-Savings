# ABI savings grid

A page over the weekly Insights Summary exports in this repository: every AB InBev site and line, with actualized and
projected time and caustic savings, week over week. Click a line to fold open its weeks and its Jira Line Task. A
line's savings only count in the totals when its Line Task has **Include savings** ticked.

It runs as a **claude.ai Artifact** and reads Jira (read-only) through each viewer's own **Atlassian MCP** connector,
with the connector layer of the shared core in [Depl-Apps](https://github.com/karel-laminar/Depl-Apps)
(`vendor/depl-apps`, a Git submodule; `app/shared` links to its `apps/shared`). Plain HTML, CSS and ES modules.

## Where the figures come from

`node tools/build.mjs` reads `manifests/*.json`, the raw exports in `data/raw` (never changed) and
`mapping/lines.json`, and writes:

- `data/processed/{site}/{year}/{site}__{start}__{end}__line-savings.csv`: one row per line, then the site total.
- `app/js/data.js`: every week and site for the page. Don't edit it: rebuild.

The calculation (`js/calc.js`), the same as the Insights HTML export (checked on 7–13 Dec 2026, see `tests/calc.test.mjs`):

| | |
| --- | --- |
| Recorded | `time_second` of every wash of the line's devices, its dose devices included |
| Time actualized / projected | `time_savings_second` / `time_predicted_savings_second` |
| Time % | savings ÷ (recorded + actualized) |
| Caustic | the first column pair the site's export has: `caustic_saved_percentage_*`, else `caustic_volume_usage_*`; % = savings ÷ (used + actualized). Sites with neither show "—". |

## Lines: mapping/lines.json

Insights reports devices, not lines. The mapping says which devices make up each line:

```json
{ "name": "GPA-Hot-CIP-Line-3", "devices": ["GPA-Hot-CIP-Line-3"], "dose": ["GPA-Hot-CIP-Line-3-Caustic-Dose"], "jira": null, "review": true }
```

- `devices`: the line's own devices; `dose`: its chemical-dose devices (their washes count in the line's recorded time).
  A dose device serving the whole site goes in the site's `site_dose` (site total only).
- `jira`: the Line Task's numeric issue id. Without it, the page finds the Line Task itself (`js/match.js`) and
  says how, in the panel:
  - **matched by name**: the same name, ignoring case and punctuation ("CIP 25N - AB Inbev Rosslyn" = `CIP-25N`);
  - **matched loosely**: the same words in any order, leaving out CIP, Station, Line, Circuit, Switchboards and
    System, and reading SV as "small vessel" (`BBT-Vessel-CIP-1` = "BBT Vessel 1"); a summary's parenthesis also
    counts as a name ("Fermentation Cold (Cold CIP)" = `Cold CIP Line`);
  - **partial match: check**: one name's words all appear in the other's and the numbers agree (`Filtration` ~
    "Filtration 1").
  Only a single candidate is taken; with none or several, the panel says so and lists the site's free Line Tasks.
- Reviewing it: `node tools/review-mapping.mjs tasks.json` prints every site's lines with the Line Task each found
  and how, and the leftovers on both sides; `--pins` prints the ids to pin. `tasks.json` is the page's Jira search
  (`[{id, key, summary, status}]`), read-only and not committed.
- `review: true`: added by `tools/seed-mapping.mjs` by a naming rule; remove it once checked.

A new device in an export: `node tools/seed-mapping.mjs` adds it (marked `review`), then check it by hand. The build
warns about devices that aren't mapped; they count in the site total only.

## Does a line's saving count? The "Include savings" item

One checklist item on the Line Task, in the field `js/config.js → SAVINGS_FIELD` (`js/savings.js`):

| On the Line Task | In the grid | In the totals |
| --- | --- | --- |
| `- [x] Include savings (done 2026-11-27)` | Counts from the first Monday on or after that day; before: "From 30 Nov" | from that week |
| `- [x] Include savings` (no date) | Counts | every week |
| `- [ ] Include savings (due 2026-12-20)` | Planned 20 Dec | not counted |
| no such item | Not included | not counted |
| no Line Task for the line | No Jira line | not counted |

### The field

A Jira admin creates it once (Settings → Issues → Custom fields), as the step checklists are made:

- **Name:** `Savings Checklist`. **Type:** Paragraph (multi-line text), the same as Installation Checklist
  (`customfield_11777`), so Jira shows the item as a real checkbox.
- **Context:** project DE, issue type Line Task (`11386`); on the Line Task create, edit and view screens.
- **Value:** one line, in the shared checklist format (`shared/lists/checklist.js`), only the item above. The dates
  are ISO days: `(due …)` while planned, `(done …)` once ticked. Other lines in the field are ignored.
- Then put its id (`customfield_…`) in `js/config.js → SAVINGS_FIELD`, run the tests and republish.

Not the description (other apps prepend dated remarks to it) and not "Savings Target" (`customfield_11096`, which
holds the target percentage).

Until `SAVINGS_FIELD` is set, or when Jira can't be read, every line is counted and the page says so. Nothing else
on the Line Task (status, steps) is looked at.

## Adding a week

1. Add the raw exports and the week's manifest (see the repository README).
2. `node tools/seed-mapping.mjs` if there are new devices; review them in `mapping/lines.json`.
3. `node tools/build.mjs`, then `npm test`.
4. Commit raw files, manifest, mapping, `data/processed` and `app/js/data.js` together, and republish.

## Tests

- `npm test`: the calculation against the real exports, the item and week rule, matching, the totals.
- `node tests/browser.cjs [folder]`: the page in Chromium against a fake connector (needs Playwright); screenshots
  into the folder when given.

## Publishing

Multi-file artifact: `node tools/publish-files.mjs` lists the files (`index.html`, `styles.css`, `js/…` and `shared/…`
from the submodule). Capability: `mcp` → server `Atlassian MCP`, tool `searchJiraIssuesUsingJql` (read-only).
Only the shared modules the app imports are published. The page carries the savings figures: keep the artifact
shared with the team only.

Published (private): https://claude.ai/artifact/4SwagYMJycLHKzoHc7HvqG (slug `1beaa594-425e-4318-a12e-e4737dbbe523`).
Republish with the same file list and that slug; the `mcp` declaration carries over.

## Shared core

`vendor/depl-apps` is pinned to one Depl-Apps commit. To take newer shared code:
`git -C vendor/depl-apps fetch origin main && git -C vendor/depl-apps checkout origin/main`, run the tests, commit the
new pin. Never copy a shared module into `app/`. Clone with `git clone --recurse-submodules` (or run
`git submodule update --init`); on Windows enable `core.symlinks` for `app/shared`.
