"""The three one-off downloads, run against stand-ins for the services, so their parsing is tested without a network:
the ONS centroids (ArcGIS, in pages), the Environment Agency LiDAR (WCS: capabilities, description, coverage as a
GeoTIFF) and OpenStreetMap (Overpass)."""

import io
import json

import numpy as np
import pandas as pd
import pytest

from pipeline import movie, streets

tifffile = pytest.importorskip("tifffile")
requests = pytest.importorskip("requests")


class Reply:
    def __init__(self, payload=None, text="", content=b""):
        self.payload, self.text, self.content = payload, text, content

    def raise_for_status(self):
        pass

    def json(self):
        return self.payload


def test_centroids_are_read_page_by_page(tmp_path, monkeypatch):
    codes = [f"E02{i:06d}" for i in range(6900)] + ["W02000001"]
    def fake_get(url, params=None, **kwargs):
        start, size = params["resultOffset"], params["resultRecordCount"]
        chunk = codes[start:start + size]
        return Reply({"features": [{"attributes": {"MSOA21CD": c, "MSOA21NM": "x"},
                                    "geometry": {"x": 500000.4 + i, "y": 180000.6}} for i, c in enumerate(chunk)],
                      "exceededTransferLimit": start + size < len(codes)})
    monkeypatch.setattr(requests, "get", fake_get)
    out = tmp_path / "points.csv"
    assert movie.fetch_points(out)
    table = pd.read_csv(out)
    assert len(table) == 6900 and table.msoa.is_monotonic_increasing
    assert table.x.iloc[0] == 500000 and table.y.iloc[0] == 180001


def test_lidar_reads_the_grid_and_its_corner(monkeypatch):
    grid = np.arange(12, dtype="float32").reshape(3, 4)
    buffer = io.BytesIO()
    tifffile.imwrite(buffer, grid, extratags=[(33922, "d", 6, (0, 0, 0, 400000.0, 300003.0, 0)),
                                              (33550, "d", 3, (1.0, 1.0, 0.0))])
    def fake_get(url, params=None, **kwargs):
        request = dict(params) if isinstance(params, list) else params
        if request["request"] == "GetCapabilities":
            return Reply(text="<wcs:Capabilities><wcs:CoverageId>dsm__1m</wcs:CoverageId></wcs:Capabilities>")
        if request["request"] == "DescribeCoverage":
            return Reply(text='<gml:Envelope axisLabels="E N" srsName="EPSG:27700">')
        return Reply(content=buffer.getvalue())
    monkeypatch.setattr(requests, "get", fake_get)
    array, x0, y1, pixel = streets.lidar("surface", (400000, 300000, 400004, 300003))
    assert array.shape == (3, 4) and (x0, y1, pixel) == (400000.0, 300003.0, 1.0)


def test_overpass_returns_the_elements(monkeypatch):
    def fake_post(url, data=None, **kwargs):
        assert "Ridge Row" in data["data"]
        return Reply({"elements": [{"type": "way", "id": 1}]})
    monkeypatch.setattr(requests, "post", fake_post)
    assert streets.overpass(streets.STREETS[0]) == [{"type": "way", "id": 1}]


def test_world_bank_copy_keeps_only_a_usable_answer(tmp_path, monkeypatch):
    from pipeline import worldbank
    monkeypatch.setattr(worldbank, "OUT", tmp_path / "copy.json")
    monkeypatch.setattr(requests, "get", lambda url, **kw: Reply([{"page": 1}, [{"value": 30.1, "date": "2022"}]]))
    assert worldbank.save() and json.loads((tmp_path / "copy.json").read_text())["answer"][1][0]["value"] == 30.1
    monkeypatch.setattr(requests, "get", lambda url, **kw: Reply([{"message": "error"}]))
    assert worldbank.save() is None
