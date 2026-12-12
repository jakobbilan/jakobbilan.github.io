"""The film's data file: one entry per council and small area, numbers present, every point inside England."""

import json

import pandas as pd

from pipeline import movie


def test_movie_matches_outputs():
    path = movie.build()
    data = json.loads(path.read_text())
    councils = pd.read_csv(movie.DATA / "councils.csv")
    areas = pd.read_csv(movie.DATA / "msoa.csv")
    assert len(data["councils"]) == len(councils)
    assert len(data["areas"]["lad"]) == len(areas)
    assert all(c["rate"] is not None and 0 < c["rate"] < 0.05 for c in data["councils"])
    x0, y0 = min(p[0] for r in data["england"] for p in r), min(p[1] for r in data["england"] for p in r)
    x1, y1 = max(p[0] for r in data["england"] for p in r), max(p[1] for r in data["england"] for p in r)
    assert all(x0 <= x <= x1 for x in data["areas"]["x"]) and all(y0 <= y <= y1 for y in data["areas"]["y"])
    assert len(data["prices"]["months"]) == len(data["prices"]["series"][0]["multiple"])
