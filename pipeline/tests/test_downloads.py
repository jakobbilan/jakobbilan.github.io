"""The saved copy of CC5's World Bank data, made against a stand-in for the API, so it is tested without a network."""

import io
import json

import numpy as np
import pandas as pd
import pytest


requests = pytest.importorskip("requests")


class Reply:
    def __init__(self, payload=None, text="", content=b""):
        self.payload, self.text, self.content = payload, text, content

    def raise_for_status(self):
        pass

    def json(self):
        return self.payload


def test_world_bank_copy_keeps_only_a_usable_answer(tmp_path, monkeypatch):
    from pipeline import worldbank
    monkeypatch.setattr(worldbank, "OUT", tmp_path / "copy.json")
    monkeypatch.setattr(requests, "get", lambda url, **kw: Reply([{"page": 1}, [{"value": 30.1, "date": "2022"}]]))
    assert worldbank.save() and json.loads((tmp_path / "copy.json").read_text())["answer"][1][0]["value"] == 30.1
    monkeypatch.setattr(requests, "get", lambda url, **kw: Reply([{"message": "error"}]))
    assert worldbank.save() is None
