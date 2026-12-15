# ABI weekly savings archive

This repository holds the original Insights Summary exports used to track AB InBev time and caustic savings week over week.

Repository: [karel-laminar/Depl-Savings](https://github.com/karel-laminar/Depl-Savings).

## Folder structure

```text
abi-savings/
├── data/
│   ├── raw/{site-id}/{year}/{site-id}__{week-start}__{week-end}__insights-summary.csv
│   └── processed/{site-id}/{year}/{site-id}__{week-start}__{week-end}__line-savings.csv
├── manifests/{week-start}__{week-end}.json
├── mapping/lines.json                 which Insights devices make up each line (and its Jira Line Task)
├── reports/{week-start}__{week-end}/abi-savings.html
├── app/                               the savings grid (claude.ai Artifact), see app/README.md
├── tools/                             build.mjs (processed CSVs + app data), seed-mapping.mjs, publish-files.mjs
├── tests/
├── vendor/depl-apps/                  Git submodule: Depl-Apps, for its shared core (apps/shared)
└── README.md
```

Raw and processed year folders exist for all 23 sites. `.gitkeep` files retain empty folders when committed to Git; they are not data or reports. `data/processed` is written by `node tools/build.mjs` from the raw files and `mapping/lines.json`; never edit it by hand.

Clone with `git clone --recurse-submodules` (or run `git submodule update --init` afterwards).

## Savings grid app

`app/` is a page over every week here: sites and lines with actualized and projected savings, week over week, and each line's Jira Line Task. A line's savings only count when its Line Task has "Include savings" ticked. How it works, the mapping and the weekly steps: [app/README.md](app/README.md).

## Filename rules

Use `{site-id}__{week-start}__{week-end}__{content}.csv`.

- Site IDs use lowercase ASCII and hyphens: `alrode`, `los-angeles`, `st-louis`, `jacarei`, `jundiai`. Keep these IDs stable even if a display name changes.
- Dates use `YYYY-MM-DD`. The period is Monday through Sunday; both dates in the filename are inclusive.
- Use the selected reporting dates, not the date the file was downloaded or copied.
- The year folder follows the week-start date, including weeks that cross a year boundary.
- `insights-summary` means the unchanged raw site export. `line-savings` is reserved for a calculated file with one row per line.
- Keep all exported devices and circuit records in the site's raw weekly file. Do not create a separate raw file for every line.
- Use one canonical file per site and week. For a corrected re-export, retain the same path and let Git record the revision; update the manifest checksum, timestamp evidence and an explanation in the commit. Never silently replace a different export.

Example for consecutive weeks:

```text
data/raw/st-louis/2026/st-louis__2026-12-07__2026-12-13__insights-summary.csv
data/raw/st-louis/2026/st-louis__2026-12-14__2026-12-20__insights-summary.csv
```

The second example is a future naming example; that file has not been created.

## Preserve raw evidence

Copy the original download without changing its bytes. Do not open and re-save it through Excel, convert units, reorder records, normalize headers, fill blanks with zero or edit device names in `data/raw`. Do transformations in `data/processed` and keep the source-to-line mappings with the processing logic.

The repository's `.gitattributes` disables Git line-ending conversion for CSV files. This keeps raw file bytes and manifest SHA-256 checksums consistent across Windows and other systems. Markdown and JSON use LF line endings.

CSV `device_name` values can include chemical-dose devices and aliases. Their distinct count is not the configured line count. CSV wash timestamps do not establish the full selected reporting week: the first and last wash may fall inside a much larger selected period, and an empty export has no wash dates.

## Weekly manifest

`manifests/2026-12-07__2026-12-13.json` covers all 23 expected sites and records:

- Site IDs, display names, zones and site export status.
- Relative raw file paths, original download filenames, SHA-256 checksums, byte sizes, data-row counts and column counts.
- The reporting dates, source URLs and selected-filter evidence.
- Timestamp provenance and explicit gaps in the original collection evidence.

Statuses have distinct meanings:

| Status | Meaning |
| --- | --- |
| `downloaded` | A CSV with data records was copied. |
| `empty_export` | The actual downloaded CSV has headers and zero records. Preserve it. |
| `not_exported` | No CSV exists for that site in this collection. The recorded reason is provided; do not create a fake empty export. |

The actual export timestamps and site reporting timezones were not recorded, so their manifest values are `null`. The Downloads modification times are retained as explicitly labelled proxies. The collector's timezone must not be used as a substitute for a site's reporting timezone. Source URLs are reconstructed from the recorded site and date selection; they were not re-opened during this copy.

Missing-site reasons come from the earlier review, not a new live check. These raw files do not independently verify the Insights Home cards or resolve the previously flagged caustic coverage gaps.

## Initial import: 7–13 December 2026

Fourteen files were matched to the earlier site-labelled copies using SHA-256 before copying. Thirteen contain records; Jacarei has a header-only export. Nine other expected sites are recorded as `not_exported` with their earlier review reason.

| Download suffix | Site ID |
| --- | --- |
| `(2)` | alrode |
| `(3)` | chamdor |
| `(4)` | newlands |
| `(5)` | prospecton |
| `(6)` | rosslyn |
| `(7)` | hyderabad |
| `(8)` | leuven |
| `(9)` | munich |
| `(10)` | apan |
| `(11)` | cartersville |
| `(12)` | los-angeles |
| `(13)` | st-louis |
| `(14)` | jacarei |
| `(15)` | rio |

The original name is `laminar_insights_summary_page_export (N).csv`. Download `(1)` is an identical St-Louis duplicate of `(13)` and was excluded. The unsuffixed download was outside this identified collection and was also excluded. All original Downloads files remain untouched.

## Add the next week

1. Select the same completed Monday–Sunday period in Insights for each site. Record the timezone and filters at collection time.
2. Download an all-device Summary CSV for each available site.
3. Copy it unchanged into the site's year folder using the filename convention above.
4. Add the weekly manifest with all 23 sites, including empty exports and unavailable sites. Record the actual export timestamp when known, and calculate the checksum from the copied file.
5. Verify the copied bytes match the downloads, the manifest paths exist and the site statuses are complete.
6. Run `node tools/seed-mapping.mjs` if the exports have new devices and review them in `mapping/lines.json`, then `node tools/build.mjs` (writes `data/processed` and `app/js/data.js`) and `npm test`.
7. Review and commit the week's changes together, then republish the app.

For processing, exclude an overlapping wash/record only under an explicit documented rule; do not infer reporting boundaries from CSV record minima and maxima. Avoid double-counting by importing each site/week's canonical raw file once.
