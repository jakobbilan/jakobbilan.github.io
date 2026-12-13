# CC8 and the data story: upload

Unzip into the root of the jakobbilan.github.io repository; the folders match the repository.

## New files
- pub-vat-cut.html (the data story), css/story.css, js/story.js
- charts/cc8a_prices.json, charts/cc8b_prices.json, charts/cc8c_changes.json, charts/cc8d_checks.json
- data/cc8_vat_quarterly.csv, data/cc8_vat_periods.csv, data/cc8_vat_changes.csv, data/cc8_vat_checks.csv, data/cc8_vat_summary.json
- notebooks/cc8_vat_passthrough.ipynb
- assets/social/pub-vat-cut-card.png (preview image for links)

## Replaced files (built on the live versions of 2 December 2026)
- portfolio.html: only the CC8 section changed
- projects.html: one link added under PP434
- css/portfolio.css: one rule added at the end (.story-link)
- sitemap.xml: one URL added, two dates updated

If your copies of these four files have other unpublished changes, do not overwrite them. Instead:
1. In portfolio.html, replace the whole <section id="cc8"> with cc8_section_only.html.
2. In projects.html, add under the PP434 links:
       <li>
           <a href="pub-vat-cut.html">The VAT cut that did not reach the menu</a>
           <span>Data story from 213,000 pub menu prices (coding challenge 8)</span>
       </li>
3. At the end of css/portfolio.css, add:
       .story-link { font: 600 0.9375rem/1.4 var(--sans); }
4. In sitemap.xml, add: <url><loc>https://jakobbilan.github.io/pub-vat-cut.html</loc><lastmod>2026-12-13</lastmod></url>

## Delete, if present (earlier CC8 versions)
- data/cc8_vat_monthly.csv, data/cc8_vat_did.csv

## Before publishing
- Rewrite every passage marked in yellow (class "draft") in your own words, then remove the class. The browser console lists any left.
- The CC8 explanation must stay within 50 words (the draft has 47).
- If you change the story's title, the preview image (assets/social/pub-vat-cut-card.png) shows figure 1's title, not the page title.

## After publishing
- Open pub-vat-cut.html and portfolio.html#cc8 on a laptop and a phone.
- Then send the competition email (deadline Wednesday 16 December).

## The notebook
Runs in Colab from the course files on GitHub; about half an hour the first time (resampling), cached in chunks so it resumes after an interruption. A run from an empty cache reproduces every point estimate exactly.
