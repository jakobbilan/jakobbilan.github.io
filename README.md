# jakobbilan.github.io

Personal website: plain HTML and CSS, served by GitHub Pages.

## Project page (PP434): council tax and home values

`project.html` compares what each home in England pays in council tax with what it is worth today.
Every number on the page is rebuilt from official open data by the code in `pipeline/`, which a
GitHub Actions workflow is scheduled for 04:00 UTC every day (GitHub starts scheduled runs when it has capacity,
often some hours later); a run that finds no new data changes no file and makes no commit.

### Layout

| Path | Contents |
| --- | --- |
| `project.html` | The page |
| `project/charts/` | One Vega-Lite specification per chart, and `theme.json`, the shared chart style |
| `project/data/` | Tables the charts read; written by the pipeline, not edited by hand |
| `project/data/codebook.md` | Codebook: every column of every table with its type, unit, range in the current build and definition, and the results of the checks on the build; written by `pipeline/codebook.py` from `pipeline/dictionary.csv` |
| `project/geo/` | Council boundaries for figure 3 (with an enlarged London inset) and a hexagon layout of councils (the pipeline takes council names and regions from it), GeoJSON |
| `project/css/`, `project/js/` | Page style; script that loads the charts and wires their controls |
| `project/vendor/`, `project/fonts/` | Pinned Vega 5.33.1, Vega-Lite 5.23.0, vega-embed 6.29.0, and the Charis SIL, Fira Sans and Libre Franklin typefaces, with licences |
| `pipeline/` | Python: finds and downloads the sources, builds `project/data`, checks the result |
| `.github/workflows/update-data.yml` | Scheduled rebuild; can also be started by hand from the Actions tab |
| `style.css`, `js/theme.js` | Style of the regular pages; the light/dark switch, which follows the device's setting until a reader picks one and remembers the choice across the site |
| `js/chart-theme.js` | Dark mode for the PP434 charts: the specs stay as they are, and every colour in a spec and in the project theme is moved to the dark ground by one rule (lightness mirrored between paper and ink in OKLab, hue and chroma kept, never less contrast than on white up to 4.5:1) |
| `tests/test_pages.py`, `.github/workflows/check-pages.yml` | After every change, each page is opened in a headless browser at laptop and phone size; any error, missing chart or sideways scrolling fails the check; so does a section over its word limit, anything left in [square brackets], a page without a skip link or a published column without a definition |

### Rebuild locally

```
pip install -r requirements.txt
python -m pytest pipeline/tests    # offline, on synthetic files laid out like the real ones
python -m pipeline.build           # first run downloads about 600 MB into pipeline/cache
python -m pipeline.build --refresh # download every source again
```

### How each source is found

| Source | Access |
| --- | --- |
| Valuation Office, Council Tax: stock of properties (CTSOP1.1, CTSOP3.1) | GOV.UK Content API, `https://www.gov.uk/api/content/<page path>`; attachment picked by file name |
| MHCLG, Council Tax levels, Tables 1 to 9 | GOV.UK Content API, as above |
| DESNZ, sub-regional fuel poverty | GOV.UK Content API, as above |
| HM Land Registry, Price Paid Data | `https://price-paid-data.publicdata.landregistry.gov.uk/pp-<year>.csv` |
| HM Land Registry, UK House Price Index | newest monthly full file, found by trying recent months |
| ONS, postcode to OA, LSOA, MSOA and LAD lookup | ArcGIS catalogue search by title; the ONS Postcode Directory is the fallback |
| Open Innovations, hexagon layout of councils | GitHub, pinned to one commit |

Page paths and file-name patterns are in `pipeline/config.py`. When a new year's release
appears, the pipeline picks it up without code changes.

### Checks

The build stops and leaves the published data untouched if any of these fail: Band D is found
for at least 290 councils and matches MHCLG's published 2026-27 values (`pipeline/fixtures`); at least 97% of sales match a postcode;
at least 6,500 small areas get a value; the number of homes in England is between 24 and 27.5
million; the flat-tax rate that raises today's total lies between 0.3% and 1.2%. Three more
checks only warn: the replication of Mortgage Introducer's Band D ÷ price ratios, the gross bill against
MHCLG's net figure, and the match to ONS income estimates. Results are saved in `project/data/summary.json` and listed, with each limit, at the end of `project/data/codebook.md`.


### Method notes

The figures' notes, moved here from the page on 27 December 2026 so that its written text stays within the
course's 800 words. Numbers are as built that day; the page and `project/data/summary.json` give the current ones.

#### Figure 1

- The series starts in January 1995, the first month every region covers; council tax bands date from April 1991.
- Prices: UK House Price Index average prices for England and its nine regions, monthly (HM Land Registry). The index adjusts for the mix of homes sold, so it corrects for changes in what was sold to track actual price change; its averages are geometric means, which sit below the simple average of sale prices. Each line divides a region’s price by its own price in January 1995; grey lines represent the other seven regions.

#### Figure 2

- Weighted by homes; bills before discounts.
- Bills: each council’s 2026-27 Band D (MHCLG) times the statutory band ratios (Local Government Finance Act 1992), averaged over the area’s homes by band (Valuation Office), before discounts and council tax support. Values: median prices of standard sales, January 2024 to August 2026, brought to October 2026 prices by council and property type (HM Land Registry), weighted by the area’s mix of types. Line: median across 40 groups of areas with equal numbers of homes, whose two ends give the figures in the title; shading: the middle half.

#### Figure 3

- Band D ÷ price results in a larger difference (14.2 times) than the actual bills do (7.8 times), since the former assumes that every home pays the Band D bill. In Burnley, 96% of homes fall into Bands A–D, and the average bill is £1,955; the Band D bill is £2,549. In Westminster, 65% of homes fall into Bands E–H, and the average bill is £1,399; the Band D bill is £1,050. The composition of the bands thus explains most of the difference.

#### Figure 4

- Sales: homes only, including purchases by companies, January 2024 onwards.

#### Figure 5

- Labelled: in each quarter of the chart, the council furthest into it on both measures, among councils with at least 1,000 fuel-poor households, with the estimated share of its fuel-poor households outside Bands A–D (“missed”).
- To arrive at the 84% coverage rate, I assume that within each small area (LSOA), households affected by fuel poverty are distributed across the various bands in the same way as all homes. The bounds (45%–99.8%) are based on the assumption that Bands E–H contain as many fuel-poor households as the area’s number of E–H homes allows (lower bound), and that fuel-poor households initially fill all of the area’s A–D homes, with only the excess living in Bands E–H (upper bound).
- The 83% figure cited by the energy department refers to “fuel stressed” households, but this term is not defined there. Figure 5 uses the official measure of fuel poverty (low income and low energy efficiency), which describes 2.47 million households in England in 2024, or 9.9%. The energy department also counts households that must spend more than 10% of their income on energy after housing costs are deducted; these are approximately 8.6 million in 2024 (the “10% measure”). Thus, the 84% is a share of around 2.5 million households; the 83% is likely a share of approximately 8.6 million.

#### Figure 6

- Income groups: fifths of areas by mean equivalised household income before housing costs, each holding a fifth of homes. Share of income: average bill ÷ average net household income. Bills before discounts and support. Fairer Share: 0.48% of value. Fairer Share’s rate raises 75% of today’s total; the other options raise all of it.
- This simulator uses area averages (not households). It calculates bills before discounts and council tax support, and assumes that grants between councils are unchanged and nobody moves or changes behaviour. The proposal put forward by Fairer Share also replaces stamp duty and charges 0.96% on second, vacant and overseas-owned homes; neither is done here.

## Portfolio page (PP434): ten coding challenges

`portfolio.html` holds challenges CC1 to CC10; CC6 is its own page, `DevolutionDashboard.html`. Charts are Vega-Lite
specifications in `charts/`, their data in `data/`, and the notebooks that made the data in `notebooks/` (each opens in
Google Colab from its link on the page). `js/portfolio.js` loads the charts.

| Challenge | Charts | Data and how it is accessed |
| --- | --- | --- |
| CC1 Hosting | Two found charts, embedded from their repositories' raw files: the Economics Observatory's Great Gatsby curve (ECOvisualisations) and Richard Davies's US household incomes (e4e collection) | Corak (2013), points traced by the Economics Observatory; `js/portfolio.js` sets Canada to Corak's published 0.19 (traced: 0.25). US Census Bureau |
| CC2 Building | `cc2a_wid_top1_pretax.json`, `cc2b_uk_marginal_rates.json` | `notebooks/cc2a_wid_download.ipynb` downloads the WID series through the Our World in Data chart API; Economics Observatory raw CSV |
| CC3 Policy debate | `cc3_bridge.json`, `cc3_dots.json`, made by `notebooks/cc3_charts.ipynb` (Altair 5.5) | `data/cc3_splinter_table1.csv` (Splinter 2025, Table 1) and `data/cc3_rates.csv` (Balkir, Saez, Yagan and Zucman 2025, Table 2; Splinter 2025) |
| CC4 Replication | `img/cc4_original.png`, `cc4a_replica.json`, `cc4b_improved.json` | `data/cc4_ft_tax_shares.csv`, from Péligry and Ragot (2025), LIS Working Paper 895, Tables A1a and A1b |
| CC5 API and scraper | `cc5a_worldbank_top10_live.json` (live World Bank Indicators API), `cc5b_tax_rates_scraped.json` | The API call is in the chart; `data/cc5_worldbank_snapshot.json` is a saved copy, checked every day and rewritten only when the answer changes, used if the API does not answer. Scraper: `notebooks/cc5_scraper_tax_rates.ipynb`, output `data/cc5_tax_rates_tidy.csv`, in which six values are corrected by hand to the highest rate their Wikipedia cell lists (Canada's VAT; the top income tax rate of Colombia, the Maldives, Poland, Sweden, and Trinidad and Tobago) |
| CC6 Loops | `DevolutionDashboard.html`: one embed call in a JavaScript loop, six charts | `data/devolution/*.json`, six series downloaded in a loop by `notebooks/cc6_devolution_loop.ipynb` from the PP434 course files (week 7, at a fixed commit), read as raw GitHub files |
| CC7 Maps | `cc7a_scotland_income_tax_points.json` (coordinates), `cc7b_gm_deprivation.json` (choropleth) | `notebooks/cc7_scotland_points.ipynb`; course files (jhellingsdata/LSE-PP434, week 7) and boundaries (jhellingsdata/map-data) |
| CC8 Big data | `cc8a_prices.json`, `cc8b_prices.json` | `notebooks/cc8_vat_passthrough.ipynb` reads the course's menu-price files (week 8) at a fixed commit and writes `data/cc8_vat_*` |
| CC9 Interactivity | `cc9a_top_rates.json` (year slider, country menu), `cc9b_middle_top.json` (year slider, country menu; fitted trend lines) | `notebooks/cc9_top_rates.ipynb` and `notebooks/cc9b_middle_top.ipynb` (OECD data via datasets/oecd-personal-income-tax) |
| CC10 Advanced analysis and ML | `cc10a_heatmap.json`, `cc10b_misses.json` | `notebooks/cc10_council_tax_ml.ipynb` (scikit-learn: today's home values predicted from the 1991 bands alone, 10-fold cross-validation against a baseline, trees and forests; the misses by council) reads the project's data at a fixed commit and writes `data/cc10_*` |

## Licences

Data: Open Government Licence v3.0 (HM Land Registry, Valuation Office, MHCLG, DESNZ, ONS);
postcode data also carries Ordnance Survey and Royal Mail rights. Hexagon layout: Open
Innovations, MIT. Photos on the project page: Dr Neil Clifton and Stephen Richards, via Geograph, CC BY-SA 2.0. Vega, Vega-Lite, vega-embed: BSD-3-Clause. Charis SIL, Fira Sans, Libre Franklin: SIL Open Font Licence 1.1.

### Licence and corrections

Code in this repository is under the MIT licence (`LICENSE`). Data, images, fonts and vendored libraries keep their own
licences: the data sources are listed with theirs on the project page; images are credited where they appear; fonts and
libraries carry their licence files in `project/fonts/` and `project/vendor/`. Found an error, or want to build on this?
[Open an issue](https://github.com/jakobbilan/jakobbilan.github.io/issues/new).

