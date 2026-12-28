"""The codebook: project/data/codebook.md, written on every build from the published tables, the definitions in
pipeline/dictionary.csv and the checks in summary.json. Types and ranges come from the data, so they never go
stale. Nothing in it depends on the day the build runs, so a build with no new data changes nothing."""

import csv
import json
from pathlib import Path

import pandas as pd

TABLES = ["councils.csv", "msoa.csv", "msoa_bins.csv", "regions.csv", "reference_rates.csv"]
REPO = "https://github.com/jakobbilan/jakobbilan.github.io"

# what each check tests, and the limit it applies (pipeline/checks.py); "warning" checks never stop the build
CHECKS = {
    "band_d_councils": ("Councils with an area Band D", "at least 290", "stop"),
    "band_d_matches_published": ("Band D against MHCLG's published values", "median gap £0.50 or less, largest £5 or less", "stop"),
    "replicates_july_2026_ranking": ("Replication of Mortgage Introducer's Band D ÷ price ratios", "90% of councils within 0.015 points", "warning"),
    "dwellings_total": ("Homes in England", "24 to 27.5 million", "stop"),
    "gross_bill_vs_mhclg": ("Gross bill per home against MHCLG's net figure", "1.0 to 1.45 times", "warning"),
    "postcode_match": ("Sales placed in a small area by postcode", "at least 97%", "stop"),
    "msoa_coverage": ("Small areas with a value", "at least 6,500", "stop"),
    "income_matched": ("Small areas matched to ONS income estimates", "at least 99%", "warning"),
    "revenue_neutral_rate": ("Flat rate that raises today's total", "0.3% to 1.2%", "stop"),
}


def definitions(path):
    """{(file, column): (unit, definition)}; the column "(rows)" says what one row of the file is."""
    with open(path, encoding="utf-8", newline="") as handle:
        return {(row["file"], row["column"]): (row["unit"].strip(), row["definition"].strip())
                for row in csv.DictReader(handle)}


def _number(x):
    if pd.isna(x):
        return ""
    if float(x).is_integer() and abs(x) >= 1:
        return f"{int(x):,}"
    return f"{x:,.4g}" if abs(x) < 1000 else f"{x:,.0f}"


def _describe(series):
    """Type and range of one column, as found in this build."""
    values = series.dropna()
    if pd.api.types.is_numeric_dtype(series):
        kind = "integer" if (values % 1 == 0).all() else "number"
        span = f"{_number(values.min())} to {_number(values.max())}" if len(values) else ""
    elif len(values) and values.astype(str).str.fullmatch(r"\d{4}-\d{2}-\d{2}").all():
        kind, span = "date", f"{values.min()} to {values.max()}"
    else:
        kind = "text"
        span = f"{values.nunique():,} values, e.g. {values.iloc[0]}" if len(values) else ""
    missing = len(series) - len(values)
    return kind, span + (f" ({missing:,} blank)" if missing else "")


def _cell(text):
    return str(text).replace("|", "\\|").replace("\n", " ")


def build(data_dir, dictionary_path):
    """Return (markdown, missing): the codebook's text and any published column without a definition."""
    data_dir = Path(data_dir)
    words = definitions(dictionary_path)
    summary = json.loads((data_dir / "summary.json").read_text(encoding="utf-8")) if (data_dir / "summary.json").exists() else {}
    lines = ["# Codebook", "",
             "The tables behind [project.html](https://jakobbilan.github.io/project.html), written by "
             f"[`pipeline/`]({REPO}/tree/main/pipeline) and rebuilt daily by "
             f"[GitHub Actions]({REPO}/actions/workflows/update-data.yml). Definitions are kept in "
             "[`pipeline/dictionary.csv`](../../pipeline/dictionary.csv); types and ranges are read from the data.", ""]
    if summary.get("sales_window") or summary.get("price_month"):
        window = summary.get("sales_window") or ["", ""]
        lines += [f"This build: sales from {window[0]} to {window[1]}, valued at {summary.get('price_month', '')} prices.", ""]
    lines += ["Tables: " + ", ".join(f"[{name}](#{name.replace('.', '')})" for name in TABLES) +
              ", and [checks on this build](#checks-on-this-build).", ""]
    missing = []
    for name in TABLES:
        path = data_dir / name
        if not path.exists():
            continue
        frame = pd.read_csv(path)
        _, rows_text = words.get((name, "(rows)"), ("", ""))
        if not rows_text:
            missing.append((name, "(rows)"))
        lines += [f"## {name}", "", f"{rows_text} {len(frame):,} rows. [Download]({name})".strip(), "",
                  "| Column | Type | Unit | Range in this build | Definition |", "| --- | --- | --- | --- | --- |"]
        for column in frame.columns:
            unit, text = words.get((name, column), ("", ""))
            if not text:
                missing.append((name, column))
            kind, span = _describe(frame[column])
            lines.append(f"| `{column}` | {kind} | {_cell(unit)} | {_cell(span)} | {_cell(text)} |")
        lines.append("")
    results = summary.get("checks") or []
    if results:
        built = str(summary.get("built", ""))[:10]
        lines += ["## Checks on this build", "",
                  f"Run by [`pipeline/checks.py`]({REPO}/blob/main/pipeline/checks.py) on the data that last changed on {built}. "
                  "A failed \"stop\" check ends the build before anything is written, so the published data always passed them; "
                  "a \"warning\" check is reported but never stops the build.", "",
                  "| Check | Limit | Type | Result | Measured |", "| --- | --- | --- | --- | --- |"]
        for result in results:
            label, limit, kind = CHECKS.get(result["check"], (result["check"], "", ""))
            lines.append(f"| {_cell(label)} | {_cell(limit)} | {kind} | {result['status']} | {_cell(result.get('detail', ''))} |")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n", missing
