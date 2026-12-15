# Agent instructions

This repository is a self-contained weekly AB InBev Insights CSV archive and calculation project. Everything required to reproduce its data outputs is in this repository. Do not rely on an earlier chat, another checkout, a Downloads folder, or an authenticated Insights session.

## Start here

1. Read `README.md`, `docs/CALCULATIONS.md`, `docs/DATA_SCHEMA.md`, and `config/sites.json`.
2. Use Python 3.10 or newer. Only the standard library is required; there are no packages to install.
3. Run `python scripts/savings.py validate --week-start 2026-12-07`.
4. Run `python scripts/savings.py calculate --week-start 2026-12-07`.
5. Run `python -m unittest discover -s tests -v` before committing calculation changes.

The script finds the repository relative to itself, so it also works from a different working directory. For tests or another checkout, `--root PATH` is a global option placed before the subcommand.

## Non-negotiable data rules

- All numeric calculation inputs come exclusively from the CSV files registered in the selected weekly manifest. Never insert Home-card readings, values from a chat/screenshot, prior-week numbers, or hardcoded savings into a calculation.
- `config/sites.json` supplies identifiers, display names, URLs, aliases and column definitions only. It must not supply savings values, percentages or fallback zeros.
- Preserve raw CSV bytes. The manifest checksum must match the actual file. `.gitattributes` disables CSV line-ending conversion.
- Missing columns, all-blank fields, empty exports and absent exports are unknown, not zero. Explicit numeric `0` is zero. Sparse fields produce sums of numeric cells with coverage flags.
- Line CSVs include only lines with source records. Write a header-only processed CSV when a site has no line records; do not emit placeholder rows. Preserve no-record line/site statuses in JSON and the manifest. Never fabricate a raw empty export for a site that was not exported. Explicit numeric zeros and missing-metric rows with source records are retained.
- Do not average percentages. Use the ratio of summed numerators and denominators over the same eligible site cohort. Keep reference-baseline and reported-usage percentages distinct.
- Do not combine caustic loss, dilution, dosage and concentration measures. Use only the configured CSV field family. An unconfigured caustic mapping remains unknown.
- Never guess a device ID or a site URL. Known links are in config; missing routes remain null. Unknown CSV device names are retained as flagged additional lines, not discarded.
- Every raw record must be assigned exactly once. Alias/dose-device rules are metadata from the initial review, not proof that future configurations are unchanged. Review unmapped devices and duplicate records; do not silently drop them.
- Do not infer a reporting timezone or selected date filter from CSV record extrema. Keep unavailable collection metadata null. A missing manifest entry is an error.
- Do not copy old export availability reasons into a new week. `init-week` starts all sites as not collected.

## Editing and verification

Prefer one canonical calculation implementation: `scripts/savings.py`. Add meaningful tests when changing formula, mapping, missing-data or cohort behavior. Update documentation for behavior changes. Re-run calculation outputs after editing the implementation or config; the JSON captures source/config/manifest checksums.

Keep generated data under `data/processed`, never in `data/raw`. Current fixture expectations in tests are independent checks of the archived CSVs, not calculation inputs. Do not add unrelated application/UI work to this data project.

Git commits/pushes require user authorization. Preserve unrelated changes and never force-push to replace another agent's work.
