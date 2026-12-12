"""The street models: footprints from Overpass geometry, heights from LiDAR first, then OSM tags, then storeys,
and the street's own frontage marked. Built from a small made-up fixture, with no download."""

import numpy as np

from pipeline import streets
from pipeline.osgb import to_grid

LAT, LON = 53.7880, -2.2350


def square(dlat, dlon, size=0.00008):
    pts = [(LAT + dlat, LON + dlon), (LAT + dlat, LON + dlon + size * 1.7), (LAT + dlat + size, LON + dlon + size * 1.7),
           (LAT + dlat + size, LON + dlon), (LAT + dlat, LON + dlon)]
    return [{"lat": a, "lon": b} for a, b in pts]


def fixture():
    street = [{"lat": LAT - 0.0002, "lon": LON - 0.0010}, {"lat": LAT - 0.0002, "lon": LON + 0.0010}]
    return [
        {"type": "way", "tags": {"highway": "residential", "name": "Ridge Row"}, "geometry": street},
        {"type": "way", "tags": {"building": "terrace"}, "geometry": square(0.0, 0.0)},                       # LiDAR
        {"type": "way", "tags": {"building": "yes", "height": "12 m"}, "geometry": square(0.0, 0.0004)},      # tag
        {"type": "way", "tags": {"building": "yes", "building:levels": "3"}, "geometry": square(0.0, -0.0004)},
        {"type": "way", "tags": {"building": "yes"}, "geometry": square(0.0015, 0.0)},                        # none
        {"type": "way", "tags": {"highway": "service"}, "geometry": street},
    ]


def rasters():
    x, y = to_grid(LAT, LON)
    box = (int(x - 200), int(y - 200), int(x + 200), int(y + 200))
    ground = np.full((400, 400), 100.0)
    surface = ground.copy()
    # the first building is 7.5 m tall; everything else is bare ground in these made-up rasters
    ring = streets.ring_of(square(0.0, 0.0))
    for i in range(400):
        for j in range(400):
            cx, cy = box[0] + j + 0.5, box[3] - i - 0.5
            if streets.inside(cx, cy, ring):
                surface[i, j] = 107.5
    return (surface, box[0], box[3], 1.0), (ground, box[0], box[3], 1.0)


def test_heights_and_sources():
    surface, ground = rasters()
    out = streets.build_street(streets.STREETS[0], fixture(), surface, ground)
    by_source = {b["source"]: b for b in out["buildings"]}
    assert abs(by_source["lidar"]["height"] - 7.5) < 0.01
    assert by_source["osm-height"]["height"] == 12.0
    assert abs(by_source["osm-levels"]["height"] - 3 * streets.STOREY) < 0.01
    assert "median-of-street" in by_source
    assert by_source["lidar"]["front"] and not by_source["median-of-street"]["front"]
    assert len(out["street_lines"]) == 1 and len(out["roads"]) == 1


def test_without_lidar_uses_tags():
    out = streets.build_street(streets.STREETS[0], fixture())
    sources = {b["source"] for b in out["buildings"]}
    assert "lidar" not in sources and {"osm-height", "osm-levels", "storeys-by-type"} <= sources


def test_placeholder_is_not_built(tmp_path, monkeypatch):
    path = tmp_path / "streets.json"
    path.write_text('{"streets": []}')
    monkeypatch.setattr(streets, "OUT", path)
    assert not streets.built()
