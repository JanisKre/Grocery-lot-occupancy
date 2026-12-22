"""Store locations of US grocery chains from OpenStreetMap (Overpass API).

Writes one CSV per run with every mapped store of the chains in CHAINS and a
fixed-seed random sample per chain for the imagery density measurement.

Data: OpenStreetMap contributors, ODbL 1.0.

Usage:  python3 fetch_stores.py [--sample 100] [--seed 20261221]
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
USER_AGENT = "grocery-lot-occupancy-research/0.1 (imagery density measurement)"

# brand tag as mapped in OSM (name-suggestion-index), the shop values the
# chain's stores carry, and the ticker the chain trades under.
CHAINS: dict[str, dict] = {
    "walmart": {
        "brand": "Walmart",
        "shops": ["supermarket", "department_store", "general"],
        "ticker": "WMT",
    },
    "kroger": {"brand": "Kroger", "shops": ["supermarket"], "ticker": "KR"},
    "costco": {
        "brand": "Costco",
        "shops": ["wholesale", "supermarket", "department_store"],
        "ticker": "COST",
    },
}


def overpass_query(brand: str, shops: list[str]) -> str:
    shop_re = "|".join(shops)
    return f"""
[out:json][timeout:180];
area["ISO3166-1"="US"][admin_level=2]->.us;
(
  nwr["brand"="{brand}"]["shop"~"^({shop_re})$"](area.us);
);
out center tags;
"""


def fetch(query: str, cache_file: Path) -> dict:
    """Overpass answer, cached on disk; retries and a mirror on server errors."""
    if cache_file.exists():
        return json.loads(cache_file.read_text())
    body = urllib.parse.urlencode({"data": query}).encode()
    last_error: Exception | None = None
    for attempt in range(6):
        url = OVERPASS_MIRRORS[attempt % len(OVERPASS_MIRRORS)]
        req = urllib.request.Request(
            url, data=body, headers={"User-Agent": USER_AGENT}
        )
        try:
            with urllib.request.urlopen(req, timeout=240) as res:
                payload = json.load(res)
            cache_file.parent.mkdir(parents=True, exist_ok=True)
            cache_file.write_text(json.dumps(payload))
            return payload
        except (
            urllib.error.HTTPError,
            urllib.error.URLError,
            TimeoutError,
            json.JSONDecodeError,  # mirrors answer errors as HTML
        ) as e:
            last_error = e
            print(f"  {url}: {e}; retrying")
            time.sleep(15 * (attempt + 1))
    raise RuntimeError(f"Overpass failed: {last_error}")


def rows_for(chain: str, spec: dict, payload: dict) -> list[dict]:
    rows = []
    for el in payload.get("elements", []):
        lat = el.get("lat") or (el.get("center") or {}).get("lat")
        lon = el.get("lon") or (el.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        tags = el.get("tags", {})
        rows.append(
            {
                "chain": chain,
                "ticker": spec["ticker"],
                "osm_type": el["type"],
                "osm_id": el["id"],
                "name": tags.get("name", ""),
                "shop": tags.get("shop", ""),
                "street": tags.get("addr:street", ""),
                "city": tags.get("addr:city", ""),
                "state": tags.get("addr:state", ""),
                "lat": round(float(lat), 7),
                "lon": round(float(lon), 7),
            }
        )
    # Contiguous US, Alaska and Hawaii only (drops mis-tagged territories).
    return [r for r in rows if 18 < r["lat"] < 72 and -180 < r["lon"] < -60]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=100)
    ap.add_argument("--seed", type=int, default=20261221)
    args = ap.parse_args()

    DATA.mkdir(exist_ok=True)
    everything: list[dict] = []
    for chain, spec in CHAINS.items():
        payload = fetch(
            overpass_query(spec["brand"], spec["shops"]),
            HERE / "cache" / "overpass" / f"{chain}.json",
        )
        rows = rows_for(chain, spec, payload)
        print(f"{chain}: {len(rows)} stores in OSM")
        everything.extend(rows)
        time.sleep(5)  # Overpass usage policy: no parallel or rapid queries

    fields = list(everything[0].keys())
    with (DATA / "stores_all.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(everything)

    rng = random.Random(args.seed)
    sample: list[dict] = []
    for chain in CHAINS:
        pool = sorted(
            (r for r in everything if r["chain"] == chain),
            key=lambda r: (r["osm_type"], r["osm_id"]),
        )
        sample.extend(rng.sample(pool, min(args.sample, len(pool))))
    with (DATA / "stores_sample.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(sample)
    print(f"sample: {len(sample)} stores (seed {args.seed})")


if __name__ == "__main__":
    main()
