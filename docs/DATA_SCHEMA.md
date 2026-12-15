# Data contract

## Source archive

`data/raw/{site-id}/{year}/{site-id}__{start}__{end}__insights-summary.csv` is an unchanged Insights Summary export. UTF-8 with or without a BOM is accepted. Headers vary by site/configuration. `device_name` must be present; field counts must be consistent. All source values remain text until an explicitly configured numeric field is calculated.

The manifest is the authority for selected reporting dates, export status, file identity and collection metadata. `downloaded` means records exist, `empty_export` means an actual header-only CSV exists, and `not_exported` means no CSV was collected. A new week starts with all sites `not_exported` / `not_collected`. Do not treat missing exports as zeros or copy old availability reasons forward without evidence.

The collector supplies `--reporting-timezone` and `--exported-at` when known. Unknown metadata stays null. Historical filesystem modification timestamps are labelled proxies, not actual export timestamps. The import command assumes the collector selected all devices; it cannot prove the UI filters from the exported rows. Update `selected_filters` / `filter_evidence` when a different scope was intentionally selected.

## Configuration

`config/sites.json` contains:

- `time_fields`: the three numeric column definitions.
- `sites[]`: stable site slug, display name, zone, known Insights routes, configured lines/device IDs, alias rules and nullable caustic field mapping.
- `lines[]`: the initial line catalogue. A device ID is a string and is used for links only, never as a numeric measurement.

The initial catalogue has 23 sites and 127 known lines. It is a snapshot, not a live roster. New devices are surfaced as unmapped lines; add reviewed IDs/aliases to config as needed. Four sites have no known Insights route; their URL is null instead of guessed. Route metadata does not imply a successful current login or current site availability.

## Generated files

For `calculate --week-start YYYY-MM-DD`:

```text
data/processed/{site-id}/{year}/{site-id}__{start}__{end}__line-savings.csv
data/processed/_weekly/{year}/abi__{start}__{end}__line-savings.csv
data/processed/_weekly/{year}/abi__{start}__{end}__site-savings.csv
data/processed/_weekly/{year}/abi__{start}__{end}__savings.json
```

Per-site line files are written for every configured site. Line CSVs contain only lines with at least one source record. Configured lines with no source records are omitted from both the per-site and consolidated line CSVs. If no lines at a site have source records, its processed line CSV contains the header only, even when the configuration lists lines. These are empty CSVs, not zero-byte files, so the column schema remains readable. Existing rows are replaced on recalculation, including when a previously populated file becomes header-only.

The 23-row consolidated site CSV, the manifest and the JSON retain site/export availability. The JSON also retains the full line catalogue with explicit `no_records` / `not_exported` states. Header-only processed files do not change a missing raw export into an `empty_export`. Raw files are never fabricated. Lines with source records and explicit numeric zeros remain in CSVs; zero savings is data. Lines with source records but missing savings fields also remain, with blank values and flags.

Flat CSV identifier columns include `site_id`, `site_name`, `zone`, `device_id`, `line_name`, `line_key`, export status/reason, result state, record/duplicate counts, raw path/checksum and Insights Home/Summary links. Site rows have empty line identifiers.

For each `time_` / `caustic_` prefix, the flat CSV includes:

| Suffix | Meaning |
| --- | --- |
| `unit` | `seconds` or `liters`. |
| `usage`, `actualized`, `projected` | Reported numeric sums; blank when unknown. |
| `reference_baseline` | Usage + actualized, when calculable. |
| `actualized_reference_pct`, `projected_reference_pct`, `combined_reference_pct` | Percent values on a 0–100 scale, not fractional rates. |
| `actualized_reported_usage_pct`, `projected_reported_usage_pct` | Savings divided by recorded usage. |
| `flags` | JSON array of metric evidence/coverage flags. |

`flags` and `csv_device_names` are JSON arrays serialized in CSV cells. Empty numeric cells mean unknown, not zero. Percentages are not rounded to UI precision in the data files.

The JSON contains `sites[]`, `lines[]`, and portfolio `totals`, plus reproducibility metadata. Every metric has its selected field names, numeric/blank cell counts and field flags under `metrics.{time|caustic}.fields`. Portfolio totals include observed amount coverage and a separately disclosed common cohort for comparable percentages.

States: `savings_reported` means at least one reported savings sum is positive; `zero_reported` requires all four savings sums to be explicit numeric zero; `partial_or_unknown` means neither of those conditions can be established; `no_records` means no assigned source rows; `not_exported` means no file was collected. Missing percentages remain null even when an amount is known.

## Failure and review behavior

Calculation fails for malformed CSV, invalid/non-finite numeric cells, mismatched checksum/size/row count, invalid week, duplicate/missing site manifest entries and noncanonical file paths. It does not silently fix those inputs.

Sparse values, missing metrics/columns, unconfirmed caustic mappings, negative numeric cells, unknown devices, duplicate rows and unknown reporting timezones produce visible flags. A successful command means the computation completed on the registered inputs; it does not certify complete source data or verified savings predictions.
