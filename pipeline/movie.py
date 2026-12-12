"""Data for the project's opening film (project/data/movie.json).

Everything is in British National Grid metres, as the boundary files are, so the page can fly a camera over one
flat map. Built from files the pipeline has already written, so it needs no download:

    python -m pipeline.movie
"""

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from shapely.geometry import Point, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
DATA, GEO = ROOT / "project" / "data", ROOT / "project" / "geo"
TOLERANCE = 300          # metres: simplification that keeps every council's outline readable at full zoom


def num(value, digits=6):
    """A plain number for JSON, or None where the source has no value."""
    return None if pd.isna(value) else round(float(value), digits)


def rings(geom, tolerance=TOLERANCE):
    """Exterior and interior rings as lists of [x, y], simplified and rounded to 10 m."""
    geom = geom.simplify(tolerance, preserve_topology=True)
    parts = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    out = []
    for part in parts:
        if part.area < tolerance * tolerance * 4:
            continue
        for ring in [part.exterior, *part.interiors]:
            out.append([[int(round(x / 50) * 50), int(round(y / 50) * 50)] for x, y in ring.coords])
    return out


def scatter_start(code, polygon, n=60):
    """A fixed point inside a council for one small area, until the small areas' own centroids are available:
    seeded by the area's code, so every build places it in the same spot."""
    seed = int(hashlib.sha1(code.encode()).hexdigest()[:8], 16)
    rng = np.random.default_rng(seed)
    minx, miny, maxx, maxy = polygon.bounds
    for _ in range(n):
        p = Point(rng.uniform(minx, maxx), rng.uniform(miny, maxy))
        if polygon.contains(p):
            return [int(p.x), int(p.y)]
    c = polygon.representative_point()
    return [int(c.x), int(c.y)]


# Where each small area's people live: ONS population-weighted centroids of the 2021 MSOAs, in British National
# Grid metres. Fetched once from the ONS ArcGIS service (the service has been published under more than one name,
# so each is tried in turn); without them the film places each area at a fixed point inside its council.
CENTROID_SERVICES = [
    "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/MSOA_December_2021_EW_PWC_V2/FeatureServer/0",
    "https://services1.arcgis.com/ESMARspQHYMw9BZ9/ArcGIS/rest/services/Middle_Super_Output_Areas_DEC_2021_EW_PWC/FeatureServer/0",
    "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/MLSOA_Dec_2021_PWC_in_England_and_Wales_2022/FeatureServer/0",
]


def fetch_points(path, timeout=30):
    """Download the centroids to path (columns msoa, x, y). Returns True if a complete English set was written."""
    import requests
    for service in CENTROID_SERVICES:
        rows, offset = [], 0
        try:
            while True:
                response = requests.get(service + "/query", timeout=timeout, headers={"User-Agent": "pipeline (jakobbilan.github.io)"},
                                        params={"where": "1=1", "outFields": "*", "returnGeometry": "true", "outSR": 27700,
                                                "f": "json", "resultOffset": offset, "resultRecordCount": 2000})
                response.raise_for_status()
                page = response.json()
                features = page.get("features", [])
                for feature in features:
                    attributes = {k.lower(): v for k, v in feature.get("attributes", {}).items()}
                    code, geometry = attributes.get("msoa21cd"), feature.get("geometry") or {}
                    if code and "x" in geometry and "y" in geometry:
                        rows.append((code, round(geometry["x"]), round(geometry["y"])))
                if not features or not page.get("exceededTransferLimit") and len(features) < 2000:
                    break
                offset += len(features)
        except Exception as error:                       # an unreachable or renamed service: try the next
            print(f"centroids: {service}: {error}")
            continue
        england = [r for r in rows if r[0].startswith("E02")]
        if len(england) >= 6800:
            pd.DataFrame(england, columns=["msoa", "x", "y"]).sort_values("msoa").to_csv(path, index=False)
            return True
        print(f"centroids: {service}: only {len(england)} English areas")
    return False


def build():
    lads = json.loads((GEO / "lad-2025-map.geojson").read_text())["features"]
    regions = json.loads((GEO / "regions-2025-map.geojson").read_text())["features"]
    councils = pd.read_csv(DATA / "councils.csv").set_index("lad")
    msoa = pd.read_csv(DATA / "msoa.csv")
    prices = pd.read_csv(DATA / "regions.csv")
    summary = json.loads((DATA / "summary.json").read_text())
    points_file = DATA / "msoa_points.csv"
    if not points_file.exists():
        fetch_points(points_file)
    points = pd.read_csv(points_file).set_index("msoa") if points_file.exists() else None

    shapes = {f["properties"]["lad"]: shape(f["geometry"]).buffer(0) for f in lads}
    region_names = prices.drop_duplicates("code").set_index("code")["region"].to_dict()
    out_councils = []
    for lad, geom in shapes.items():
        if lad not in councils.index:
            continue
        row = councils.loc[lad]
        centre = geom.representative_point()
        out_councils.append({
            "lad": lad, "name": row["name"], "region": row["region"], "x": int(centre.x), "y": int(centre.y),
            "rate": num(row["rate_mix"]), "press": num(row["rate_press"]),
            "value": int(row["value"]), "bill": int(round(row["bill"])), "band_d": num(row["band_d"], 2),
            "homes": int(row["dwellings"]), "rings": rings(geom),
        })
    out_regions = [{"code": f["properties"]["region"], "name": region_names.get(f["properties"]["region"], ""),
                    "rings": rings(shape(f["geometry"]).buffer(0), 400)} for f in regions]
    england = unary_union([shape(f["geometry"]).buffer(0) for f in regions])

    areas = {"lad": [], "value": [], "rate": [], "homes": [], "x": [], "y": []}
    lad_index = {c["lad"]: i for i, c in enumerate(out_councils)}
    for row in msoa.itertuples():
        if row.lad not in lad_index:
            continue
        if points is not None and row.msoa in points.index:
            x, y = int(round(points.at[row.msoa, "x"], -1)), int(round(points.at[row.msoa, "y"], -1))
        else:
            x, y = scatter_start(row.msoa, shapes[row.lad])
        areas["lad"].append(lad_index[row.lad])
        areas["value"].append(int(row.value))
        areas["rate"].append(float(f"{row.rate:.4g}"))
        areas["homes"].append(int(row.dwellings))
        areas["x"].append(x)
        areas["y"].append(y)

    months = sorted(prices["date"].unique())
    series = []
    for code, group in prices.groupby("code"):
        group = group.set_index("date").reindex(months)
        series.append({"code": code, "name": group["region"].dropna().iloc[0],
                       "multiple": [None if pd.isna(v) else round(float(v), 3) for v in group["multiple"]],
                       "price": [None if pd.isna(v) else int(v) for v in group["price"]]})

    bins = pd.read_csv(DATA / "msoa_bins.csv")
    movie = {
        "crs": "EPSG:27700",
        "approximate_area_points": points is None,
        "england": rings(england, 600),
        "regions": out_regions,
        "councils": out_councils,
        "areas": areas,
        "median": {"value": bins["value"].round(0).astype(int).tolist(), "rate": bins["rate"].round(6).tolist(),
                   "p25": bins["rate_p25"].round(6).tolist(), "p75": bins["rate_p75"].round(6).tolist()},
        "prices": {"months": [m[:7] for m in months], "series": series},
        "neutral_rate": round(summary["england"]["revenue_neutral_rate"], 6),
        "theta_today": round(summary["facts"]["fig6"]["theta_today"], 4),
        "pair": ["E07000117", "E09000033"],
    }
    path = DATA / "movie.json"
    path.write_text(json.dumps(movie, separators=(",", ":"), allow_nan=False))
    return path


if __name__ == "__main__":
    p = build()
    print(p, round(p.stat().st_size / 1024), "KB")
