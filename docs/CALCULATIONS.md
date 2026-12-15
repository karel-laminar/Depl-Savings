# CSV calculation specification

## Inputs and scope

All numerical inputs come from the selected weekly manifest's CSV files. The CLI does not read Home-card figures, old calculated results, screenshots, network services, or local Downloads. Site metadata and CSV field definitions are versioned in `config/sites.json`.

The script validates SHA-256, byte size, row count, status, canonical filename and reporting week before calculating. CSV record timestamps are retained as source evidence; the script does not re-filter or infer the selected date range from their minima/maxima. Correct date-filter selection remains a collection responsibility. Reporting timezones were not captured for the initial week.

## Grouping

The original CSV rows are wash/circuit/device records, not necessarily production lines. Names are matched to the configured line catalogue after lowercase/alphanumeric normalization and the explicit alias rules. Alrode's configured dose suffix rule maps `-Acid-Dose` and `-Caustic-Dose` records to their parent line. The other dose aliases are enumerated in config.

Each row is assigned exactly once. Unknown names become flagged additional line rows with a null device ID. Site calculations use all the site's raw rows; line calculations use each assigned subset. Exact duplicate CSV records are counted and retained with a review flag, rather than silently deduplicated. A configured line with no CSV records remains present with unknown metrics in JSON, but has no placeholder row in line CSV outputs. A site with no source line records receives a header-only processed line CSV. This changes output representation, not calculations or raw export status.

## Sums and missing data

For a configured field, sum the numeric cells with `math.fsum`, without early rounding. Retain source precision in generated CSV/JSON.

| Input state | Result |
| --- | --- |
| Explicit numeric `0` | Known zero. |
| Column missing | Null; `column_missing`. |
| Column present, every cell blank | Null; `all_blank`. |
| Some numeric cells and some blanks | Sum numeric cells; flag `reported_cells_only` and expose numeric/blank counts. This is a reported subtotal, not proof the missing cells are zero. |
| No rows | Unknown, even when the CSV has headers. |
| No export or no field mapping | Unknown. |
| Invalid numeric text or NaN/infinity | Fail with an error. |
| Negative numeric values | Retain the numbers and flag them for review; do not clamp to zero. |

JSON uses `null`; processed CSV uses an empty cell. Neither means zero. No optional zero-filling mode is provided.

## Time

Use these CSV columns, in seconds:

| Meaning | CSV field |
| --- | --- |
| Reported cleaning usage, U | `time_second` |
| Actualized savings, A | `time_savings_second` |
| Projected savings, P | `time_predicted_savings_second` |

The reference baseline is `B = U + A` when U is positive and A is known, and B is positive.

```text
Actualized reference % = 100 × A / (U + A)
Projected reference %  = 100 × P / (U + A)
Combined reference %   = 100 × (A + P) / (U + A)

Actualized reported-usage % = 100 × A / U
Projected reported-usage %  = 100 × P / U
```

Each numerator must be known for its percentage. Combined reference % requires both A and P. An unknown A prevents a reference baseline and reference percentages; P/U may still be calculable. U equal to zero never produces a percentage, even if savings exist. Percentages can exceed 100%; they are not clipped.

These are two different percentage bases. `U + A` is a reconstructed reference, adding back observed actualized savings; `U` is the recorded usage. The reference formula is documented from the original review, not independently verified provider logic for every future configuration. Calculations do not claim to validate Insights' underlying predictions or causal savings.

Example from St-Louis / SH17-SYS2's CSV records: U = 192,840 seconds and A = 28,668 seconds, so B = 221,508 seconds. The actualized reference percentage is approximately 12.9%. Projected percentages use the unrounded P sum from the same records and the same B. No displayed Home number is used.

## Caustic

All configured caustic fields are in liters. The same two percentage formulas apply to the selected caustic U, A and P. No gallons conversion is needed for the CSV calculations.

| Site | Usage U | Actualized A | Projected P |
| --- | --- | --- | --- |
| Newlands, Munich | `caustic_saved_percentage_liter` | `caustic_saved_percentage_savings_liter` | Not configured; unknown |
| Los Angeles, Jacarei | `caustic_volume_usage_liter` | `caustic_volume_usage_savings_liter` | `caustic_volume_usage_predicted_savings_liter` |
| St-Louis | `caustic_lost_to_delay_liter` | `caustic_lost_to_delay_savings_liter` | `caustic_lost_to_delay_predicted_savings_liter` |

The other sites have no confirmed field-family mapping in config. Their caustic results remain unknown, even if other caustic columns exist in their CSV. A null projected field does not imply a zero projection. These definitions came from the initial review; another agent must inspect the CSV schema and the metric definition before changing a mapping.

The raw CSVs contain different chemical measures (usage, losses, dilution, etc.). Do not add “lost to drain” and “lost to delay”, or substitute total recirculated caustic, to manufacture a consolidated measure. The selected reference field can represent different site-specific definitions; cross-site caustic sums are descriptive totals of the configured field families, not a chemically standardized concentration/mass comparison. Mappings and exclusions remain visible in the JSON.

Cartersville's current CSV has a `caustic_volume_usage_predicted_savings_liter` column with reported values, but the site does not yet have a confirmed caustic metric mapping. This is a documented coverage gap; no external card value is used to fill it.

## Site and portfolio totals

Site totals sum the site's source CSV fields directly. Portfolio `reported_sum` values sum known site-level reported amounts and disclose contributing/missing site counts; an entirely missing metric is null. They are not complete totals when sites or cells are missing.

Portfolio `comparable_percentages` use one shared cohort per metric: sites where U, A and P are all known, U is positive and B is positive. Sum U, A and P over that same cohort, then divide. Never average site or line percentages. The contributing site IDs and excluded-site count are saved. This denominator may cover fewer sites than the observed amount totals, so the JSON includes the cohort's own amounts alongside its percentages.

Numeric-cell sums can still have sparse-field flags inside eligible sites. Cohort eligibility is based on reported numeric aggregates, not a claim that every CSV cell is complete. Review field-level coverage flags before interpreting any subtotal as a complete result.

## Why CSV-only results can differ from the earlier saved Home figures

The CSVs contain time savings for Newlands, although the original Home transcription had no time metric there. CSV-only calculations include those numeric source fields. Conversely, Home previously displayed some zeros where the CSV has no numeric value; this pipeline leaves those unknown. No historical Home totals or fallback zeros are hardcoded to force agreement.

## Reproducibility

Outputs include the raw file checksums, manifest/config/source-code checksums, algorithm version, field names, numeric/blank counts, grouping names, duplicate flags and metric units. Running the same code against the same manifest/config/CSVs produces the same bytes. Do not manually edit generated totals. Add new raw evidence, update metadata/definitions where warranted, and recalculate.
