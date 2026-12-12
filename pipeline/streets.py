"""The two streets the film ends on, as small 3D models (project/data/streets.json).

Building outlines and roads come from OpenStreetMap (ODbL), through the Overpass API. Each building's height is
measured where possible: Environment Agency LiDAR (Open Government Licence) gives the height of the surface (roofs,
trees) and of the bare ground on a 1 m grid, and a building's height is the difference, taken over its footprint.
Where the LiDAR service cannot be reached, a height tagged in OpenStreetMap is used, then its number of storeys;
the file records which source each height came from.

The streets do not change, so the file is fetched once and kept:
    python -m pipeline.streets           build it if it is missing
    python -m pipeline.streets --refresh build it again
"""

import argparse
import io
import json
import re
import sys
from pathlib import Path

import numpy as np

from .osgb import to_grid

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "project" / "data" / "streets.json"

STREETS = [
    {"key": "burnley", "street": "Ridge Row", "area": "Burnley", "lad": "E07000117", "radius": 150},
    {"key": "westminster", "street": "Eaton Square", "area": "City of Westminster", "lad": "E09000033", "radius": 120},
]
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
QUERY = """[out:json][timeout:120];
area["boundary"="administrative"]["name"="{area}"]->.a;
way["highway"]["name"="{street}"](area.a)->.s;
(
  .s;
  way["building"](around.s:{radius});
  relation["building"](around.s:{radius});
  way["highway"](around.s:{radius});
  way["leisure"="garden"](around.s:30);
);
out tags geom;"""
LIDAR = {
    "surface": ["https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-first-return-dsm-1m/wcs",
                "https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-last-return-dsm-1m/wcs"],
    "ground": ["https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wcs"],
}
STOREY = 3.2          # metres a storey, for buildings with a storey count but no measured height
# storeys usual for a type of building, used only where neither LiDAR nor OpenStreetMap gives a height
TYPE_STOREYS = {"house": 2, "terrace": 2, "semidetached_house": 2, "detached": 2, "bungalow": 1, "garage": 1,
                "garages": 1, "shed": 1, "apartments": 3, "residential": 3, "retail": 2, "commercial": 3}
ON_STREET = 30        # metres: a building this close to the street's centre line faces onto it
HEADERS = {"User-Agent": "jakobbilan.github.io pipeline (council tax project)"}


# ---- downloads --------------------------------------------------------------------------------------------

def overpass(street):
    import requests
    query = QUERY.format(**street)
    last = None
    for url in OVERPASS:
        try:
            response = requests.post(url, data={"data": query}, headers=HEADERS, timeout=180)
            response.raise_for_status()
            elements = response.json().get("elements", [])
            if elements:
                return elements
            last = "no elements"
        except Exception as error:
            last = error
    raise RuntimeError(f"Overpass: {street['street']}: {last}")


def lidar(kind, box):
    """One LiDAR raster over box = (x0, y0, x1, y1) in National Grid metres, as (array, x0, y1, pixel):
    rows run from north to south. None if no service answers."""
    import requests
    import tifffile
    for base in LIDAR[kind]:
        try:
            caps = requests.get(base, params={"service": "WCS", "request": "GetCapabilities", "version": "2.0.1"},
                                headers=HEADERS, timeout=60)
            caps.raise_for_status()
            coverage = re.search(r"<(?:wcs:)?CoverageId>([^<]+)</(?:wcs:)?CoverageId>", caps.text).group(1)
            described = requests.get(base, params={"service": "WCS", "request": "DescribeCoverage", "version": "2.0.1",
                                                   "CoverageId": coverage}, headers=HEADERS, timeout=60).text
            labels = re.search(r'axisLabels="([^"]+)"', described)
            ax, ay = labels.group(1).split()[:2] if labels else ("E", "N")
            response = requests.get(base, headers=HEADERS, timeout=120, params=[
                ("service", "WCS"), ("version", "2.0.1"), ("request", "GetCoverage"), ("CoverageId", coverage),
                ("subset", f"{ax}({box[0]},{box[2]})"), ("subset", f"{ay}({box[1]},{box[3]})"),
                ("format", "image/tiff")])
            response.raise_for_status()
            with tifffile.TiffFile(io.BytesIO(response.content)) as tif:
                page = tif.pages[0]
                array = page.asarray().astype(float)
                tags = page.tags
                if "ModelTiepointTag" in tags and "ModelPixelScaleTag" in tags:
                    tie, scale = tags["ModelTiepointTag"].value, tags["ModelPixelScaleTag"].value
                    x0, y1, pixel = tie[3] - tie[0] * scale[0], tie[4] + tie[1] * scale[1], scale[0]
                else:
                    x0, y1, pixel = box[0], box[3], 1.0
            array[(array < -100) | (array > 2000)] = np.nan          # no-data values
            return array, x0, y1, pixel
        except Exception as error:
            print(f"LiDAR {kind}: {base}: {error}", file=sys.stderr)
    return None


# ---- geometry ---------------------------------------------------------------------------------------------

def ring_of(geometry):
    return [list(to_grid(p["lat"], p["lon"])) for p in geometry if p]


def closed(ring):
    return len(ring) >= 4 and abs(ring[0][0] - ring[-1][0]) < 0.5 and abs(ring[0][1] - ring[-1][1]) < 0.5


def inside(x, y, ring):
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi, xj, yj = ring[i][0], ring[i][1], ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def distance_to_lines(x, y, lines):
    best = float("inf")
    for line in lines:
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            dx, dy = bx - ax, by - ay
            t = 0 if dx == dy == 0 else max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
            best = min(best, ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2) ** 0.5)
    return best


def number(text):
    match = re.match(r"\s*([0-9]+(?:\.[0-9]+)?)", str(text or ""))
    return float(match.group(1)) if match else None


def measured(ring, surface, ground):
    """A building's height from LiDAR: the 75th percentile of surface minus ground over the 1 m cells inside it."""
    if surface is None or ground is None:
        return None
    s, sx0, sy1, sp = surface
    g, gx0, gy1, gp = ground
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    heights = []
    for y in np.arange(np.floor(min(ys)) + 0.5, max(ys), 1.0):
        for x in np.arange(np.floor(min(xs)) + 0.5, max(xs), 1.0):
            if not inside(x, y, ring):
                continue
            si, sj = int((sy1 - y) / sp), int((x - sx0) / sp)
            gi, gj = int((gy1 - y) / gp), int((x - gx0) / gp)
            if 0 <= si < s.shape[0] and 0 <= sj < s.shape[1] and 0 <= gi < g.shape[0] and 0 <= gj < g.shape[1]:
                h = s[si, sj] - g[gi, gj]
                if np.isfinite(h):
                    heights.append(h)
    if len(heights) < 4:
        return None
    height = float(np.percentile(heights, 75))
    # under 2 m the scan shows no building here (gone, or not yet built when surveyed): use the tags instead
    return None if height < 2.0 else min(height, 120.0)


def build_street(street, elements, surface=None, ground=None):
    centre_lines, roads, gardens, raw = [], [], [], []
    for element in elements:
        tags = element.get("tags", {})
        if element["type"] == "way" and "geometry" in element:
            ring = ring_of(element["geometry"])
            if tags.get("highway"):
                (centre_lines if tags.get("name") == street["street"] else roads).append(ring)
            elif tags.get("building") and closed(ring):
                raw.append((ring, tags))
            elif tags.get("leisure") == "garden" and closed(ring):
                gardens.append(ring)
        elif element["type"] == "relation" and tags.get("building"):
            for member in element.get("members", []):
                if member.get("role") == "outer" and "geometry" in member:
                    ring = ring_of(member["geometry"])
                    if closed(ring):
                        raw.append((ring, tags))
    if not centre_lines:
        raise RuntimeError(f"{street['street']}: the street itself was not found")

    buildings = []
    for ring, tags in raw:
        cx, cy = sum(p[0] for p in ring[:-1]) / (len(ring) - 1), sum(p[1] for p in ring[:-1]) / (len(ring) - 1)
        height, source = measured(ring, surface, ground), "lidar"
        if height is None and number(tags.get("height")):
            height, source = number(tags.get("height")), "osm-height"
        if height is None and number(tags.get("building:levels")):
            levels = number(tags.get("building:levels")) + (number(tags.get("roof:levels")) or 0) * 0.5
            height, source = levels * STOREY, "osm-levels"
        if height is None and tags.get("building") in TYPE_STOREYS:
            height, source = TYPE_STOREYS[tags["building"]] * STOREY, "storeys-by-type"
        buildings.append({"ring": ring, "height": height, "source": source if height is not None else None,
                          "front": distance_to_lines(cx, cy, centre_lines) <= ON_STREET})
    known = [b["height"] for b in buildings if b["height"] is not None]
    fill = float(np.median(known)) if known else None
    for b in buildings:
        if b["height"] is None:
            b["height"], b["source"] = fill, ("median-of-street" if fill is not None else None)
    buildings = [b for b in buildings if b["height"] is not None]

    xs = [p[0] for line in centre_lines for p in line]
    ys = [p[1] for line in centre_lines for p in line]
    centre = [round((min(xs) + max(xs)) / 2, 1), round((min(ys) + max(ys)) / 2, 1)]
    local = lambda ring: [[round(p[0] - centre[0], 1), round(p[1] - centre[1], 1)] for p in ring]
    sources = {}
    for b in buildings:
        sources[b["source"]] = sources.get(b["source"], 0) + 1
    return {
        "key": street["key"], "street": street["street"], "lad": street["lad"], "centre": centre,
        "buildings": [{"ring": local(b["ring"]), "height": round(b["height"], 1), "source": b["source"],
                       "front": b["front"]} for b in buildings],
        "street_lines": [local(line) for line in centre_lines],
        "roads": [local(line) for line in roads],
        "gardens": [local(ring) for ring in gardens],
        "height_sources": sources,
    }


def built():
    """True once the file holds both streets (the repository starts with an empty placeholder)."""
    try:
        return len(json.loads(OUT.read_text()).get("streets", [])) == len(STREETS)
    except (OSError, ValueError):
        return False


def build(refresh=False):
    if built() and not refresh:
        return OUT
    streets = []
    for street in STREETS:
        elements = overpass(street)
        lines = [ring_of(e["geometry"]) for e in elements
                 if e["type"] == "way" and e.get("tags", {}).get("name") == street["street"] and "geometry" in e]
        xs = [p[0] for line in lines for p in line]
        ys = [p[1] for line in lines for p in line]
        pad = street["radius"] + 40
        box = (int(min(xs) - pad), int(min(ys) - pad), int(max(xs) + pad), int(max(ys) + pad))
        surface, ground = lidar("surface", box), lidar("ground", box)
        streets.append(build_street(street, elements, surface, ground))
    OUT.write_text(json.dumps({
        "crs": "metres east and north of each street's centre (British National Grid)",
        "sources": {"buildings": "OpenStreetMap contributors (ODbL)",
                    "heights": "Environment Agency LIDAR Composite DSM and DTM, 1 m (Open Government Licence)"},
        "streets": streets}, separators=(",", ":"), allow_nan=False))
    return OUT


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--refresh", action="store_true", help="download the streets again")
    path = build(parser.parse_args().refresh)
    print(path, round(path.stat().st_size / 1024), "KB")
