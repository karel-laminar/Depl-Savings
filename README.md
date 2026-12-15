# ABI weekly CSV savings

[karel-laminar/Depl-Savings](https://github.com/karel-laminar/Depl-Savings) archives weekly AB InBev Insights Summary CSVs and calculates time and caustic savings by site and line.

**All numerical calculation inputs come exclusively from the CSV exports.** Home-card readings, screenshots, old calculated totals and chat history are not inputs. This repository contains the definitions, mappings, scripts, tests and original CSVs needed to reproduce its data outputs offline.

## Quick start

Requires **Python 3.10+**, with no third-party packages. From the repository root:

```sh
python scripts/savings.py validate --week-start 2026-12-07
python scripts/savings.py calculate --week-start 2026-12-07
python -m unittest discover -s tests -v
```

The archived week has 23 site entries, 14 raw exports, 2,705 source records and 127 configured lines. Thirteen exports contain records; Jacarei is a real header-only export. Nine sites have no export. The calculation also retains newly observed, unmapped CSV devices as flagged additional lines in future weeks.

The CLI finds this repository relative to its own location, not your current working directory. To point it at another checkout, put `--root /path/to/checkout` **before** the subcommand. Python is the only required runtime; no Insights login, network connection or local Downloads folder is required to calculate existing weeks.

## Where to find the context

| File | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Operating instructions for other agents. |
| [docs/CALCULATIONS.md](docs/CALCULATIONS.md) | Exact formulas, source fields, missing-data rules and aggregation cohorts. |
| [docs/DATA_SCHEMA.md](docs/DATA_SCHEMA.md) | Raw/processed schemas, statuses, flags and collection metadata. |
| [docs/SITES.md](docs/SITES.md) | Individual site Insights links and route limitations. |
| [config/sites.json](config/sites.json) | Site/line identifiers, links, aliases and CSV column mappings; no savings numbers. |
| [scripts/savings.py](scripts/savings.py) | Canonical import, validation and calculation implementation. |
| [tests/test_savings.py](tests/test_savings.py) | Calculation, integrity, portability and archived-data checks. |

## Folder and naming rules

```text
data/
  raw/{site-id}/{year}/{site-id}__{week-start}__{week-end}__insights-summary.csv
  processed/{site-id}/{year}/{site-id}__{week-start}__{week-end}__line-savings.csv
  processed/_weekly/{year}/abi__{week-start}__{week-end}__line-savings.csv
  processed/_weekly/{year}/abi__{week-start}__{week-end}__site-savings.csv
  processed/_weekly/{year}/abi__{week-start}__{week-end}__savings.json
manifests/{week-start}__{week-end}.json
```

Use lowercase ASCII site slugs and hyphens (`los-angeles`, `st-louis`, `jacarei`), ISO dates (`YYYY-MM-DD`), and Monday-Sunday periods with inclusive filename dates. The year follows the week-start date even across New Year. Use reporting dates, not download dates. Keep one canonical raw file per site/week, containing all exported devices and records. `.gitkeep` retains empty scaffold directories and is not data.

Never edit/re-save a raw CSV, fill blanks with zero, convert units, rename source devices, reorder rows or drop records. CSV line-ending conversion is disabled by `.gitattributes`; copied bytes and SHA-256 must remain identical. Generated data belongs under `data/processed`.

## Collect and calculate a new week

Initialize the next reporting period:

```sh
python scripts/savings.py init-week --week-start 2026-12-14
```

This creates a manifest with all 23 sites initially `not_exported` / `not_collected`. It does not reuse previous savings or previous unavailable-site reasons.

Select the completed week's exact dates and all devices in Insights. Download each available site's Summary CSV. Import each file using its known site ID:

```sh
python scripts/savings.py import --week-start 2026-12-14 --site st-louis --csv "/path/to/download.csv"
```

Add `--reporting-timezone America/Chicago` only if that was the site's actual reporting timezone, and `--exported-at 2026-12-21T09:00:00Z` only if that actual export timestamp is known. Those are examples, not defaults. Otherwise metadata stays null. The CLI cannot infer or verify UI date/device filters from the CSV records; the collector must record any narrower scope in the manifest.

Import copies bytes into the canonical raw path and updates the manifest checksum, size, row count and source filename. A different file at an existing site/week path is rejected unless `--replace` is supplied for an intentional correction; Git records that revision. An identical import is a no-op. Do not use filesystem modification time as an actual export timestamp.

Repeat for the other sites. For sites without an export, update the manifest's `reason` based on current evidence. An actual header-only CSV is `empty_export`; missing files are `not_exported`, not fake empty CSVs.

Then validate, calculate and inspect the data/coverage flags:

```sh
python scripts/savings.py validate --week-start 2026-12-14
python scripts/savings.py calculate --week-start 2026-12-14
python -m unittest discover -s tests -v
```

The consolidated site CSV has all 23 sites. Line CSVs include only lines with source records; a site with no line records gets an empty CSV containing the header only. Lines with explicit zero savings remain included because zero is data. The JSON retains configured lines without records as unknown, plus source fields, numeric/blank cell counts, line mappings and comparable-site cohorts. The manifest still distinguishes missing exports from actual empty exports. Review unmapped devices, negative values, duplicate rows and unconfirmed metric mappings before committing the week's raw files, manifest and generated data together.

## Calculation limits that matter

- Time is measured in seconds; configured caustic fields are in liters. Amounts and both percentage bases are saved without UI rounding.
- Missing columns, all-blank buckets, no rows and no export remain unknown. Sums of sparse fields are explicitly reported-numeric-cell subtotals, not complete estimates.
- Reference percentages divide by `usage + actualized savings`; reported-usage percentages divide by `usage`. Neither percentage uses a zero/unknown denominator. Portfolio percentages use a disclosed common site cohort and a ratio of sums, never an average of percentages.
- Caustic definitions differ by site. Only five sites currently have explicit field-family mappings. Others remain unknown; unrelated caustic loss/dilution/dosage columns are not automatically combined. This includes the documented Cartersville mapping gap.
- A successful calculation is not independent validation of the provider's savings predictions or of the original date/filter selection.

See [CALCULATIONS.md](docs/CALCULATIONS.md) before changing any formula or field definition.

## Initial collection provenance

The week `2026-12-07__2026-12-13` was imported from Downloads exports `(2)` through `(15)`, mapped in this order: Alrode, Chamdor, Newlands, Prospecton, Rosslyn, Hyderabad, Leuven, Munich, Apan, Cartersville, Los Angeles, St-Louis, Jacarei, Rio. Each source matched the prior site-labelled copy by SHA-256. Download `(1)` was an identical St-Louis duplicate of `(13)` and was excluded; the unsuffixed download was outside this identified collection. Source Downloads files were not modified.

The initial manifest explicitly preserves unknown site reporting timezones and actual export timestamps as null. Its filesystem modification timestamps are labelled proxies, and unavailable-site reasons are historical observations. They are not automatically carried into future weeks. No numeric Home readings are stored or required by this calculation pipeline.
