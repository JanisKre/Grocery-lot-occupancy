#!/usr/bin/env python3
"""Store locations of the study's candidate retailers from OpenStreetMap.

    python3 scripts/fetch_retail_stores.py             # fetch (cached) and write
    python3 scripts/fetch_retail_stores.py --tally     # print what OSM holds per brand

Reads data/firms.csv (ticker, firm, segment) and data/banners.csv (ticker,
OSM brand value, the shop or amenity values that are a store of that
banner, optionally the brand:wikidata id a store must carry). One Overpass
query per firm, cached in cache/overpass/; a rerun sends no request twice.

Two objects of one firm within 100 m are one store (a building and a node
for the same store, or two banners under one roof); the building is kept.
A pharmacy or chemist within 100 m of another firm's store is a counter
inside that store, not a store, and is dropped.

Writes data/retail_stores_us_all.csv (one row per store) and
data/retail_stores_us_counts.csv (stores per firm and banner).

Source: OpenStreetMap contributors, ODbL 1.0. Standard library only.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE = ROOT / "cache" / "overpass"
OVERPASS_MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
USER_AGENT = "grocery-lot-occupancy-research/0.1 (store locations)"
SAME_SITE_M = 100.0
FIELDS = [
    "ticker", "banner", "name", "kind", "state", "postcode", "lat", "lon",
    "osm_type", "osm_id", "retrieved_on",
]


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def query(brands: list[str]) -> str:
    parts = []
    for b in brands:
        q = b.replace("\\", "\\\\").replace('"', '\\"')
        parts.append(f'  nwr["brand"="{q}"]["shop"](area.us);')
        parts.append(f'  nwr["brand"="{q}"]["amenity"="pharmacy"](area.us);')
    return (
        "[out:json][timeout:600];\n"
        'area["ISO3166-1"="US"][admin_level=2]->.us;\n(\n'
        + "\n".join(parts)
        + "\n);\nout center tags;\n"
    )


def fetch(ticker: str, brands: list[str]) -> dict:
    """Overpass answer for one firm, cached; the cache key holds the brands."""
    key = re.sub(r"[^A-Za-z0-9]+", "-", "_".join(sorted(brands)))[:120]
    path = CACHE / f"{ticker}_{len(brands)}_{abs(hash_text(key))}.json"
    if path.exists():
        return json.loads(path.read_text())
    body = urllib.parse.urlencode({"data": query(brands)}).encode()
    last: Exception | None = None
    for attempt in range(8):
        url = OVERPASS_MIRRORS[attempt % len(OVERPASS_MIRRORS)]
        req = urllib.request.Request(url, data=body, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=660) as res:
                payload = json.load(res)
            if "elements" not in payload:
                raise json.JSONDecodeError("no elements", "", 0)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(payload))
            time.sleep(5)  # Overpass usage policy: no rapid queries
            return payload
        except (
            urllib.error.HTTPError,
            urllib.error.URLError,
            TimeoutError,
            json.JSONDecodeError,  # mirrors answer errors as HTML
        ) as e:
            last = e
            print(f"  {ticker} {url}: {e}; retrying", flush=True)
            time.sleep(20 * (attempt + 1))
    raise RuntimeError(f"Overpass failed for {ticker}: {last}")


def hash_text(text: str) -> int:
    import hashlib

    return int(hashlib.sha256(text.encode()).hexdigest()[:8], 16)


def metres(a: dict, b: dict) -> float:
    lat1, lon1, lat2, lon2 = (float(a["lat"]), float(a["lon"]), float(b["lat"]), float(b["lon"]))
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    return 6371008.8 * math.hypot(x, math.radians(lat2 - lat1))


def near(rows: list[dict], limit: float):
    """Pairs of rows closer than `limit` metres, by a grid of 0.002° cells."""
    cell = 0.002
    grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    for i, r in enumerate(rows):
        grid[(int(float(r["lat"]) // cell), int(float(r["lon"]) // cell))].append(i)
    for (cy, cx), members in grid.items():
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for j in grid.get((cy + dy, cx + dx), ()):
                    for i in members:
                        if i < j and metres(rows[i], rows[j]) < limit:
                            yield i, j


def one_per_site(rows: list[dict]) -> tuple[list[dict], int, int]:
    """Drop in-store pharmacy counters and second objects of one store."""
    rank = {"relation": 0, "way": 1, "node": 2}
    drop: set[int] = set()
    counters = 0
    pharmacy = ("amenity=pharmacy", "shop=chemist")
    pairs = list(near(rows, SAME_SITE_M))
    for i, j in pairs:
        if rows[i]["ticker"] == rows[j]["ticker"]:
            continue
        for a, b in ((i, j), (j, i)):
            if rows[a]["kind"] in pharmacy and rows[b]["kind"] not in pharmacy and a not in drop:
                drop.add(a)
                counters += 1
    doubles = 0
    for i, j in pairs:
        if rows[i]["ticker"] != rows[j]["ticker"] or i in drop or j in drop:
            continue
        key = lambda k: (rank[rows[k]["osm_type"]], int(rows[k]["osm_id"]))  # noqa: E731
        drop.add(max(i, j, key=key))
        doubles += 1
    return [r for k, r in enumerate(rows) if k not in drop], counters, doubles


def kind_of(tags: dict) -> str:
    if "shop" in tags:
        return f'shop={tags["shop"]}'
    return f'amenity={tags.get("amenity", "")}'


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tally", action="store_true")
    ap.add_argument("--only", help="comma-separated tickers")
    args = ap.parse_args()

    firms = read_csv(DATA / "firms.csv")
    banners = read_csv(DATA / "banners.csv")
    only = set(args.only.split(",")) if args.only else None
    rows: list[dict[str, str]] = []
    tally: Counter = Counter()
    for firm in firms:
        ticker = firm["ticker"]
        if only and ticker not in only:
            continue
        mine = [b for b in banners if b["ticker"] == ticker]
        if not mine:
            print(f"{ticker}: no banner in banners.csv", file=sys.stderr)
            return 1
        payload = fetch(ticker, [b["brand"] for b in mine])
        retrieved = payload.get("osm3s", {}).get("timestamp_osm_base", "")[:10]
        rule = {b["brand"]: b for b in mine}
        kept = 0
        for el in payload["elements"]:
            lat = el.get("lat") or (el.get("center") or {}).get("lat")
            lon = el.get("lon") or (el.get("center") or {}).get("lon")
            # The 50 states only (drops territories and mis-tagged objects).
            if lat is None or lon is None or not (18 < lat < 72 and -180 < lon < -60):
                continue
            t = el.get("tags", {})
            b = rule.get(t.get("brand", ""))
            if b is None:
                continue
            kind = kind_of(t)
            wd = t.get("brand:wikidata", "")
            tally[(ticker, b["brand"], kind, wd)] += 1
            values = b["values"].split("|")
            if b["values"] != "*" and kind not in values:
                continue
            if b["wikidata"] and wd != b["wikidata"]:
                continue
            kept += 1
            rows.append(
                {
                    "ticker": ticker,
                    "banner": b["brand"],
                    "name": t.get("name", ""),
                    "kind": kind,
                    "state": t.get("addr:state", ""),
                    "postcode": t.get("addr:postcode", ""),
                    "lat": f"{lat:.6f}",
                    "lon": f"{lon:.6f}",
                    "osm_type": el["type"],
                    "osm_id": str(el["id"]),
                    "retrieved_on": retrieved,
                }
            )
        print(f"{ticker}: {kept} stores kept of {len(payload['elements'])} objects", flush=True)

    if args.tally:
        for (ticker, brand, kind, wd), n in sorted(tally.items()):
            print(f"{ticker}\t{brand}\t{kind}\t{wd}\t{n}")
        return 0

    found = len(rows)
    rows, counters, doubles = one_per_site(rows)
    print(f"{found} objects: {counters} pharmacy counters in another firm's store and "
          f"{doubles} second objects of one store dropped")
    rows.sort(key=lambda r: (r["ticker"], r["banner"], r["osm_type"], int(r["osm_id"])))
    with (DATA / "retail_stores_us_all.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    counts = Counter((r["ticker"], r["banner"]) for r in rows)
    with (DATA / "retail_stores_us_counts.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["ticker", "banner", "stores"])
        for (ticker, banner), n in sorted(counts.items()):
            w.writerow([ticker, banner, n])
    print(f"{len(rows)} stores of {len({r['ticker'] for r in rows})} firms written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
