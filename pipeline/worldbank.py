"""A saved copy of the World Bank data behind CC5's live chart (data/cc5_worldbank_snapshot.json).

The chart calls the World Bank Indicators API each time the page opens. If the API does not answer, the portfolio
falls back on this copy. Each data update fetches the answer again and rewrites the copy only if the answer has
changed, so an unchanged answer leaves nothing to commit and the copy keeps the date it was taken. The request is read
from the chart's own specification, so the copy always matches the call the chart makes.

    python -m pipeline.worldbank
"""

import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = ROOT / "charts" / "cc5a_worldbank_top10_live.json"
OUT = ROOT / "data" / "cc5_worldbank_snapshot.json"


def save(timeout=60):
    """Fetch the chart's request and save the answer with the time it was taken. Returns the path, or None if the
    API gave no usable answer (the previous copy, if any, is kept)."""
    import requests
    url = json.loads(SPEC.read_text())["data"]["url"]
    response = requests.get(url, timeout=timeout, headers={"User-Agent": "jakobbilan.github.io pipeline"})
    response.raise_for_status()
    answer = response.json()
    rows = answer[1] if isinstance(answer, list) and len(answer) == 2 else None
    if not rows or not any(row.get("value") is not None for row in rows):
        return None
    if OUT.exists():
        try:
            previous = json.loads(OUT.read_text())
        except ValueError:
            previous = None
        if previous and previous.get("url") == url and previous.get("answer") == answer:
            return OUT   # same answer as the saved copy: leave the file, and its date, as they are
    OUT.write_text(json.dumps({"taken": datetime.now(timezone.utc).strftime("%Y-%m-%d"), "url": url,
                               "answer": answer}, separators=(",", ":")))
    return OUT


if __name__ == "__main__":
    print(save())
