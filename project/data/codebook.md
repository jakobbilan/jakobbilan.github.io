# Codebook

The tables behind [project.html](https://jakobbilan.github.io/project.html), written by [`pipeline/`](https://github.com/jakobbilan/jakobbilan.github.io/tree/main/pipeline) and rebuilt daily by [GitHub Actions](https://github.com/jakobbilan/jakobbilan.github.io/actions/workflows/update-data.yml). Definitions are kept in [`pipeline/dictionary.csv`](../../pipeline/dictionary.csv); types and ranges are read from the data.

This build: sales from 2024-01-01 to 2026-08-31, valued at 2026-10 prices.

Tables: [councils.csv](#councilscsv), [msoa.csv](#msoacsv), [msoa_bins.csv](#msoa_binscsv), [regions.csv](#regionscsv), [reference_rates.csv](#reference_ratescsv), and [checks on this build](#checks-on-this-build).

## councils.csv

One row per council (local authority district) in England. 296 rows. [Download](councils.csv)

| Column | Type | Unit | Range in this build | Definition |
| --- | --- | --- | --- | --- |
| `lad` | text | ONS code | 296 values, e.g. E06000001 | Council code (2025 boundaries). |
| `name` | text |  | 296 values, e.g. Hartlepool | Council name. |
| `region` | text |  | 9 values, e.g. North East | Region of England. |
| `dwellings` | integer | homes | 1,160 to 469,260 | Homes on the council tax list (Valuation Office, CTSOP). |
| `band_d` | number | £ a year | 1,028 to 2,765 | Area Band D for 2026-27, including parish precepts (MHCLG, Table 9). |
| `bill` | integer | £ a year | 1,153 to 3,272 | Average bill per home at the council's mix of bands, before discounts and support. |
| `value` | integer | £ | 137,600 to 1,109,900 | Average value of a home, from standard sales in its small areas, weighted by homes. |
| `price` | integer | £ | 133,803 to 1,141,355 (1 blank) | Average price in the latest month of the UK House Price Index; used only for the press ratio. Blank for the Isles of Scilly. |
| `rate_mix` | number | share of value | 0.001551 to 0.01428 | Total bills ÷ total home values: the effective rate the charts use. |
| `rate_press` | number | share of value | 0.001279 to 0.01847 (1 blank) | Band D ÷ average price: the ratio press rankings use. |
| `share_ad` | number | share of homes | 0.2463 to 0.9854 | Share of homes in Bands A to D. |
| `households` | integer | households | 1,010 to 441,537 | Households in the fuel poverty statistics (DESNZ, 2024 data). |
| `fuel_poor` | integer | households | 175 to 60,832 | Fuel-poor households (DESNZ, 2024 data). |
| `fp_rate` | number | share of households | 0.0556 to 0.1733 | Fuel-poor households ÷ households. |
| `fp_outside_ad` | integer | households | 104 to 7,939 | Fuel-poor households outside Bands A to D, estimated in proportion to homes in Bands E to H in each neighbourhood (LSOA). |
| `fp_outside_ad_min` | integer | households | 0 to 761 | Lowest possible number of fuel-poor households outside Bands A to D. |
| `fp_outside_ad_max` | integer | households | 175 to 24,806 | Highest possible number of fuel-poor households outside Bands A to D. |
| `sales_2m` | integer | sales | 0 to 1,553 | Standard sales of £2 million or more in the sales window (the surcharge's lowest threshold). |
| `sales_all` | integer | sales | 52 to 31,368 | Standard sales in the sales window. |
| `r_local` | number | share of value | 0.001551 to 0.01428 | Flat rate that would raise the council's current total (equal to rate_mix). |

## msoa.csv

One row per small area (middle layer super output area, MSOA). 6,856 rows. [Download](msoa.csv)

| Column | Type | Unit | Range in this build | Definition |
| --- | --- | --- | --- | --- |
| `msoa` | text | ONS code | 6,856 values, e.g. E02000001 | Small area code (2021 boundaries). |
| `name` | text |  | 6,789 values, e.g. City of London | Small area name (House of Commons Library; Valuation Office name where missing). |
| `lad` | text | ONS code | 296 values, e.g. E09000001 | Code of the council the area is in. |
| `council` | text |  | 296 values, e.g. City of London | Name of the council the area is in. |
| `region` | text |  | 9 values, e.g. London | Region of England. |
| `dwellings` | integer | homes | 1,160 to 12,860 | Homes on the council tax list. |
| `bill` | integer | £ a year | 899 to 4,029 | Average bill per home at the area's mix of bands, before discounts and support. |
| `value` | integer | £ | 68,700 to 2,376,900 | Average value of a home, from standard sales brought to one month by the House Price Index; rounded to £100. |
| `rate` | number | share of value | 0.000887 to 0.02567 | Bill ÷ value. |
| `sales` | integer | sales | 22 to 1,119 | Standard sales behind the area's value. |
| `r_local` | number | share of value | 0.001551 to 0.01428 | Flat rate that would raise the current total of the area's council. |
| `income` | integer | £ a year | 20,800 to 107,600 | Equivalised net household income before housing costs (ONS small-area estimates), used to rank areas into fifths; rounded to £100. |
| `income_group` | integer | fifth | 1 to 5 | Income fifth of the area by income, 1 (lowest) to 5 (highest); each fifth holds a fifth of homes. |
| `net_income` | integer | £ a year | 20,700 to 84,500 | Net annual household income (ONS small-area estimates), the denominator of bill as a share of income; rounded to £100. |

## msoa_bins.csv

One row per fortieth of England's homes, ordered by the value of their area. 40 rows. [Download](msoa_bins.csv)

| Column | Type | Unit | Range in this build | Definition |
| --- | --- | --- | --- | --- |
| `bin` | integer | group | 0 to 39 | Group, from 0 (cheapest areas) to 39 (dearest). |
| `value` | integer | £ | 118,400 to 917,700 | Median value in the group, weighted by homes. |
| `rate_p25` | number | share of value | 0.001838 to 0.01345 | 25th percentile of bill ÷ value in the group, weighted by homes. |
| `rate` | number | share of value | 0.002698 to 0.0148 | Median of bill ÷ value in the group, weighted by homes. |
| `rate_p75` | number | share of value | 0.003325 to 0.01604 | 75th percentile of bill ÷ value in the group, weighted by homes. |
| `dwellings` | integer | homes | 645,810 to 652,390 | Homes in the group. |

## regions.csv

One row per region (and England) and month since January 1995. 3,820 rows. [Download](regions.csv)

| Column | Type | Unit | Range in this build | Definition |
| --- | --- | --- | --- | --- |
| `region` | text |  | 10 values, e.g. North East | Region of England, or England. |
| `code` | text | ONS code | 10 values, e.g. E12000001 | Region code. |
| `date` | date | month | 1995-01-01 to 2026-10-01 | First day of the month. |
| `price` | integer | £ | 38,528 to 581,320 | Average price in the UK House Price Index. |
| `multiple` | number | × January 1995 | 0.9678 to 7.295 | Price as a multiple of January 1995. |

## reference_rates.csv

One row per reference line drawn on the charts. 5 rows. [Download](reference_rates.csv)

| Column | Type | Unit | Range in this build | Definition |
| --- | --- | --- | --- | --- |
| `key` | text |  | 5 values, e.g. fairer_share | Name the charts use for the line. |
| `label` | text |  | 5 values, e.g. Fairer Share proposal | Label shown on the charts. |
| `rate` | number | share | 0.0048 to 0.8079 | The line's value: a rate, or a share of homes or households (see label). |

## Checks on this build

Run by [`pipeline/checks.py`](https://github.com/jakobbilan/jakobbilan.github.io/blob/main/pipeline/checks.py) on the data that last changed on 2026-12-27. A failed "stop" check ends the build before anything is written, so the published data always passed them; a "warning" check is reported but never stops the build.

| Check | Limit | Type | Result | Measured |
| --- | --- | --- | --- | --- |
| Councils with an area Band D | at least 290 | stop | pass | 296 councils with an area Band D |
| Band D against MHCLG's published values | median gap £0.50 or less, largest £5 or less | stop | pass | 295 councils compared; median gap £0.00, largest £0.00 |
| Replication of Mortgage Introducer's Band D ÷ price ratios | 90% of councils within 0.015 points | warning | warn | 77% of 295 councils within 0.015 points of the published Band D / price ratio |
| Homes in England | 24 to 27.5 million | stop | pass | 25.94m homes in England |
| Gross bill per home against MHCLG's net figure | 1.0 to 1.45 times | warning | pass | gross £2,220 per home vs MHCLG net £1,868 (1.19x) |
| Sales placed in a small area by postcode | at least 97% | stop | pass | 100.00% of sales matched to an area |
| Small areas with a value | at least 6,500 | stop | pass | 6,856 MSOAs with a value |
| Small areas matched to ONS income estimates | at least 99% | warning | pass | 100.0% of areas matched to ONS income estimates |
| Flat rate that raises today's total | 0.3% to 1.2% | stop | pass | 0.642% |
