"""
PP434 portfolio, CC3. Policy debate: use a visualisation in policy commentary.

Question: do the 400 wealthiest US tax units pay a lower total tax rate than all taxpayers?
  BSYZ     = Balkir, Saez, Yagan & Zucman (2025), "How Much Tax Do US Billionaires Pay?",
             NBER Working Paper 34170 (Table 2)
  Splinter = Splinter (2025), "Comment on 'How Much Tax Do Billionaires Pay?'",
             working paper, davidsplinter.com (Table 1)

Figure 1 (bridge): Splinter's four adjustments take the gap from BSYZ's -6 pp to +13 pp.
Figure 2 (dot plot): in both studies the top 400 sit below top earners.

Style follows scientific-figure conventions: Okabe-Ito colour-blind-safe colours, one hue plus
greys, shape and fill carrying meaning as well as colour (so it survives greyscale), L-shaped
axes with outward ticks and no gridlines, interval whiskers with caps, a Helvetica-type font.

Reads   data/cc3_splinter_table1.csv, data/cc3_rates.csv
Writes  charts/cc3_bridge.json, charts/cc3_dots.json   (Vega-Lite v5, data inline)

Altair 5.x writes Vega-Lite 5, which is what cc3_section.html loads:
    pip install "altair==5.5.0"
Light-mode colours are baked in; cc3_section.html swaps in dark-mode colours.
"""
from pathlib import Path

import altair as alt
import pandas as pd

HERE = Path(__file__).resolve().parent if "__file__" in globals() else Path.cwd()
DATA, OUT = HERE / "data", HERE / "charts"

# Chart wording is a draft: rewrite it in your own words before publishing.
TEXT = {
    "bridge_x": "Top 400 minus all taxpayers (pp)",
    "bridge_desc": (
        "Bridge chart. BSYZ estimate the top 400 pay 6 points less than all taxpayers. "
        "Splinter’s four adjustments add 3, 8, 5 and 3 points, ending at 13 points more."
    ),
    "dots_x": "Total effective tax rate, 2018–20 (%)",
    "dots_desc": (
        "Dot plot. BSYZ: top 400 23.8%, all taxpayers 30.2%, top earners about 45%. "
        "Splinter: all taxpayers 25%, top 400 38%, top earners 45%."
    ),
}

FONT = "'Helvetica Neue', Helvetica, Arial, 'Liberation Sans', sans-serif"
INK = {"text": "#1a1a1a", "muted": "#4d4d4d", "faint": "#bdbdbd"}  # light mode

# Okabe-Ito colours plus a neutral grey. cc3_section.html swaps grey and blue for dark mode.
GREY, BLUE, VERMILLION, GREEN = "#707070", "#0072b2", "#d55e00", "#009e73"
BLUE_TINT = "rgba(0,114,178,0.25)"

# Adjustment type -> (fill, stroke, dash): one hue, three treatments.
KINDS = {
    "Study estimate": (GREY, GREY, [1, 0]),
    "Definition choice": (BLUE, BLUE, [1, 0]),
    "Assumption": ("transparent", BLUE, [4, 2]),
    "Data gap": (BLUE_TINT, BLUE, [1, 0]),
}
# Group -> (shape, fill, stroke): shape and colour both identify the group.
GROUPS = {
    "All taxpayers": ("circle", "transparent", GREY),
    "Top 400": ("circle", VERMILLION, VERMILLION),
    "Top earners": ("square", GREEN, GREEN),
}
MINUS = "\u2212"
FIT = alt.AutoSizeParams(type="fit-x", contains="padding")  # fill the container width only


def signed(v: float, unit: str = "") -> str:
    """+3 / −6 with a typographic minus."""
    return f"{v:+.0f}".replace("-", MINUS) + unit


def scale_from(table: dict, i: int) -> alt.Scale:
    return alt.Scale(domain=list(table), range=[v[i] for v in table.values()])


def themed(chart, legend: dict):
    """Light-mode defaults. cc3_section.html recolours the named styles for dark mode
    and moves legends below the plot on narrow screens."""
    return (
        chart.configure(
            background="transparent", font=FONT,
            style={
                "label": {"color": INK["text"]},
                "note": {"color": INK["muted"]},
                "zero": {"color": INK["text"]},
                "whisker": {"color": INK["text"]},
                "bracket": {"color": INK["muted"]},
                "connector": {"color": INK["faint"]},
            },
        )
        .configure_view(stroke=None)
        .configure_axis(
            grid=False, domainColor=INK["muted"], domainWidth=0.8,
            tickColor=INK["muted"], tickWidth=0.8, tickSize=4,
            labelColor=INK["text"], labelFontSize=11, labelPadding=4,
            titleColor=INK["text"], titleFontSize=11, titleFontWeight="normal", titlePadding=8,
        )
        .configure_legend(
            labelColor=INK["text"], labelFontSize=11, symbolStrokeWidth=1.25, symbolSize=110,
            rowPadding=5, columnPadding=16, **legend,
        )
    )


# ---------- Figure 1: bridge from BSYZ to Splinter ----------
def bridge_data(t1: pd.DataFrame) -> pd.DataFrame:
    d = t1.sort_values("order").reset_index(drop=True)
    d["gap"] = d["top400_rate"] - d["all_rate"]
    d["start"] = d["gap"].shift(fill_value=0)
    d.loc[d["kind"] == "Study estimate", "start"] = 0  # estimates are drawn from zero
    d["end"] = d["gap"]
    d["delta"] = d["end"] - d["start"]
    d["side"] = ["right" if e >= s else "left" for s, e in zip(d["start"], d["end"])]
    d["text"] = [
        signed(g) if k == "Study estimate" else signed(dl)
        for k, g, dl in zip(d["kind"], d["gap"], d["delta"])
    ]
    d["gap_text"] = d["gap"].map(lambda g: signed(g, " pp"))

    # Self-checks against Splinter's Table 1: the steps must bridge the two estimates.
    steps = d[d["kind"] != "Study estimate"]
    assert steps["delta"].tolist() == [3, 8, 5, 3], steps["delta"].tolist()
    assert d["gap"].iloc[0] == -6 and d["gap"].iloc[-1] == 13
    assert steps["delta"].sum() == d["gap"].iloc[-1] - d["gap"].iloc[0]
    return d


def bridge_chart(d: pd.DataFrame, width="container") -> alt.LayerChart:
    y = alt.Y(
        "step:N", sort=d["step"].tolist(), title=None, scale=alt.Scale(paddingOuter=0.3),
        axis=alt.Axis(labelLimit=190, labelPadding=6),
    )
    x_scale = alt.Scale(domain=[-10, 20], nice=False, zero=False)
    x_axis = alt.Axis(
        values=list(range(-10, 21, 5)), title=TEXT["bridge_x"],
        labelExpr=f"datum.value > 0 ? '+' + datum.value : datum.value < 0 ? '{MINUS}' + abs(datum.value) : '0'",
    )
    legend = alt.Legend(title=None, symbolType="square")
    base = alt.Chart(d).encode(y=y)

    zero = alt.Chart(pd.DataFrame({"start": [0]})).mark_rule(strokeWidth=0.8, style="zero").encode(
        x=alt.X("start:Q", scale=x_scale, axis=x_axis)
    )
    bars = base.mark_bar(size=14, strokeWidth=1.25).encode(
        x=alt.X("start:Q", scale=x_scale, axis=x_axis),
        x2="end:Q",
        fill=alt.Fill("kind:N", scale=scale_from(KINDS, 0), legend=legend),
        stroke=alt.Stroke("kind:N", scale=scale_from(KINDS, 1), legend=legend),
        strokeDash=alt.StrokeDash("kind:N", scale=scale_from(KINDS, 2), legend=legend),
        tooltip=[
            alt.Tooltip("step:N", title="Step"),
            alt.Tooltip("text:N", title="Change (pp)"),
            alt.Tooltip("gap_text:N", title="Gap after step"),
            alt.Tooltip("note:N", title="What it does"),
        ],
    )
    ranged = base.transform_filter("isValid(datum.gap_lo)")
    whiskers = ranged.mark_rule(strokeWidth=1, style="whisker", yOffset=13).encode(x="gap_lo:Q", x2="gap_hi:Q")
    caps = ranged.transform_fold(["gap_lo", "gap_hi"], as_=["bound", "pos"]).mark_tick(
        size=6, thickness=1, style="whisker", yOffset=13
    ).encode(x="pos:Q")
    right = base.transform_filter("datum.side == 'right'").mark_text(
        align="left", dx=5, fontSize=11, style="label"
    ).encode(x="end:Q", text="text:N")
    left = base.transform_filter("datum.side == 'left'").mark_text(
        align="right", dx=-5, fontSize=11, style="label"
    ).encode(x="end:Q", text="text:N")
    return alt.layer(zero, bars, whiskers, caps, right, left).properties(
        width=width, height=alt.Step(40), autosize=FIT, description=TEXT["bridge_desc"]
    )


# ---------- Figure 2: where each study puts the top 400 ----------
def dots_data(r: pd.DataFrame):
    r = r.copy()
    r["label"] = [("≈" if a else "") + f"{v:g}" for v, a in zip(r["rate"], r["approx"])]
    span = r.groupby("study", sort=False)["rate"].agg(lo="min", hi="max").reset_index()
    w = r.pivot(index="study", columns="group", values="rate")
    gaps = pd.DataFrame({
        "study": w.index,
        "lo": w["Top 400"],
        "hi": w["Top earners"],
        "gap": w["Top 400"] - w["Top earners"],
    })
    gaps["mid"] = (gaps["lo"] + gaps["hi"]) / 2
    assert (gaps["gap"] < 0).all(), "top 400 should sit below top earners in both studies"
    gaps["text"] = gaps["gap"].map(lambda g: signed(g, " pp"))
    return r, span, gaps


def dots_chart(r, span, gaps, width="container") -> alt.LayerChart:
    y = alt.Y(
        "study:N", sort=r["study"].drop_duplicates().tolist(), title=None,
        scale=alt.Scale(paddingOuter=0.1), axis=alt.Axis(labelPadding=6),
    )
    x_scale = alt.Scale(domain=[20, 50], nice=False, zero=False)
    x_axis = alt.Axis(values=list(range(20, 51, 5)), title=TEXT["dots_x"])
    legend = alt.Legend(title=None)

    line = alt.Chart(span).mark_rule(strokeWidth=0.8, style="connector").encode(
        x=alt.X("lo:Q", scale=x_scale, axis=x_axis), x2="hi:Q", y=y
    )
    ranged = alt.Chart(r).transform_filter("isValid(datum.lo)")
    whiskers = ranged.mark_rule(strokeWidth=1.25, color=VERMILLION).encode(x="lo:Q", x2="hi:Q", y=y)
    caps = ranged.transform_fold(["lo", "hi"], as_=["bound", "pos"]).mark_tick(
        size=7, thickness=1.25, color=VERMILLION
    ).encode(x="pos:Q", y=y)
    marks = alt.Chart(r).mark_point(size=85, strokeWidth=1.5, opacity=1).encode(
        x="rate:Q", y=y,
        shape=alt.Shape("group:N", scale=scale_from(GROUPS, 0), legend=legend),
        fill=alt.Fill("group:N", scale=scale_from(GROUPS, 1), legend=legend),
        stroke=alt.Stroke("group:N", scale=scale_from(GROUPS, 2), legend=legend),
        tooltip=[
            alt.Tooltip("study:N", title="Study"),
            alt.Tooltip("group:N", title="Group"),
            alt.Tooltip("label:N", title="Rate (%)"),
            alt.Tooltip("definition:N", title="Definition"),
        ],
    )
    values = alt.Chart(r).mark_text(baseline="top", dy=9, fontSize=10.5, style="label").encode(
        x="rate:Q", y=y, text="label:N"
    )
    bracket = alt.Chart(gaps).mark_rule(strokeWidth=0.8, style="bracket", yOffset=-15).encode(
        x="lo:Q", x2="hi:Q", y=y
    )
    bracket_ends = alt.Chart(gaps).transform_fold(["lo", "hi"], as_=["bound", "pos"]).mark_tick(
        size=5, thickness=0.8, style="bracket", yOffset=-12.5
    ).encode(x="pos:Q", y=y)
    bracket_text = alt.Chart(gaps).mark_text(baseline="bottom", dy=-19, fontSize=10.5, style="note").encode(
        x="mid:Q", y=y, text="text:N"
    )
    return alt.layer(line, whiskers, caps, marks, values, bracket, bracket_ends, bracket_text).properties(
        width=width, height=alt.Step(64), autosize=FIT, description=TEXT["dots_desc"]
    )


def build(width="container"):
    t1 = pd.read_csv(DATA / "cc3_splinter_table1.csv")
    rates = pd.read_csv(DATA / "cc3_rates.csv")
    bridge = themed(
        bridge_chart(bridge_data(t1), width),
        legend=dict(orient="bottom-left", direction="vertical", columns=1, offset=10, padding=7,
                    strokeColor=INK["faint"]),
    )
    dots = themed(
        dots_chart(*dots_data(rates), width=width),
        legend=dict(orient="bottom", direction="horizontal", columns=3),
    )
    return bridge, dots


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    bridge, dots = build()
    bridge.save(OUT / "cc3_bridge.json")
    dots.save(OUT / "cc3_dots.json")
    print("Saved", OUT / "cc3_bridge.json", "and", OUT / "cc3_dots.json")
