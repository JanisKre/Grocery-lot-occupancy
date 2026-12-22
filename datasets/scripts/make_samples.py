#!/usr/bin/env python3
"""Small store lists of US grocery stores for trying the app's import.

    python3 scripts/make_samples.py --from-overpass DIR   # rebuild data/grocery_stores_us_all.csv
    python3 scripts/make_samples.py                       # write data/grocery_stores_us_{n}.csv
    python3 scripts/make_samples.py --check               # verify the committed files

Source: OpenStreetMap (ODbL 1.0), the Overpass answers that
research/imagery_density/fetch_stores.py caches per chain.

Selection (deterministic, standard library only): within each chain the
stores are ranked by the SHA-256 hash of their OSM object ("way/123"); the
samples take the chains in turn (Walmart, Kroger, Costco, Walmart, …) in that
order. Smaller sets are therefore subsets of larger ones
(10 ⊂ 50 ⊂ 100 ⊂ 250 ⊂ 500) and every chain is present from 3 stores on.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
ALL = DATA / "grocery_stores_us_all.csv"
SIZES = (10, 50, 100, 250, 500)
CHAINS = [  # order of the round robin; brand as in OSM, ticker
    ("walmart", "Walmart", "WMT"),
    ("kroger", "Kroger", "KR"),
    ("costco", "Costco", "COST"),
]
FIELDS = [
    "ID", "Name", "Chain", "Ticker", "Street", "House Number", "Postal Code",
    "City", "State", "Latitude", "Longitude", "OSM Type", "OSM ID", "Source URL",
    "Retrieved On",
]


def from_overpass(directory: Path) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    for key, brand, ticker in CHAINS:
        payload = json.loads((directory / f"{key}.json").read_text())
        retrieved = payload.get("osm3s", {}).get("timestamp_osm_base", "")[:10]
        for el in payload.get("elements", []):
            lat = el.get("lat") or (el.get("center") or {}).get("lat")
            lon = el.get("lon") or (el.get("center") or {}).get("lon")
            if lat is None or lon is None or not (18 < lat < 72 and -180 < lon < -60):
                continue
            t = el.get("tags", {})
            rows.append(
                {
                    "Name": t.get("name") or brand,
                    "Chain": brand,
                    "Ticker": ticker,
                    "Street": t.get("addr:street", ""),
                    "House Number": t.get("addr:housenumber", ""),
                    "Postal Code": t.get("addr:postcode", ""),
                    "City": t.get("addr:city", ""),
                    "State": t.get("addr:state", ""),
                    "Latitude": f"{lat:.7f}",
                    "Longitude": f"{lon:.7f}",
                    "OSM Type": el["type"],
                    "OSM ID": str(el["id"]),
                    "Source URL": f"https://www.openstreetmap.org/{el['type']}/{el['id']}",
                    "Retrieved On": retrieved,
                }
            )
    rows.sort(key=lambda r: (r["Chain"], r["OSM Type"], int(r["OSM ID"])))
    for i, r in enumerate(rows, 1):
        r["ID"] = str(i)
    return rows


def rank(row: dict[str, str]) -> str:
    return hashlib.sha256(f'{row["OSM Type"]}/{row["OSM ID"]}'.encode()).hexdigest()


def round_robin(rows: list[dict[str, str]], n: int) -> list[dict[str, str]]:
    queues = [
        sorted((r for r in rows if r["Chain"] == brand), key=rank)
        for _, brand, _ in CHAINS
    ]
    picked: list[dict[str, str]] = []
    i = 0
    while len(picked) < n and any(queues):
        q = queues[i % len(queues)]
        if q:
            picked.append(q.pop(0))
        i += 1
    return sorted(picked, key=lambda r: int(r["ID"]))


def render(rows: list[dict[str, str]]) -> str:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=FIELDS, quoting=csv.QUOTE_ALL, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    return buf.getvalue()


def read_all() -> list[dict[str, str]]:
    with ALL.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--from-overpass", type=Path)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    if args.from_overpass:
        DATA.mkdir(parents=True, exist_ok=True)
        ALL.write_text(render(from_overpass(args.from_overpass)), encoding="utf-8")
    rows = read_all()
    stale = []
    for n in SIZES:
        path = DATA / f"grocery_stores_us_{n}.csv"
        text = render(round_robin(rows, n))
        if args.check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                stale.append(path.name)
        else:
            path.write_text(text, encoding="utf-8")
    if stale:
        print("out of date: " + ", ".join(stale), file=sys.stderr)
        return 1
    print(f"{len(rows)} stores; samples {', '.join(map(str, SIZES))} "
          + ("match" if args.check else "written"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
