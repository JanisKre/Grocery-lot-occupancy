"""Parking lots and roofs of the pilot's stores, from OpenStreetMap.

For each Costco store of the fixed sample: the parking polygons and the
store building, by the rules of PROTOCOL.md ("Sample"). Writes

    data/lots.json   polygons per store (lon/lat rings)
    data/lots.csv    one row per store: polygons, pixels, whether it enters

Usage:  python3 lots.py      (Overpass answers are cached in cache/overpass)
"""

from __future__ import annotations

import csv
import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

import geo

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
CACHE = HERE / "cache" / "overpass"
STORES = HERE.parent / "imagery_density" / "data" / "stores_sample.csv"
OVERPASS_MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
USER_AGENT = "grocery-lot-occupancy-research/0.1 (parking outlines)"
CHAIN = "costco"
FETCH_M = 450  # anything with a part this near the store point is fetched
LOT_CENTROID_M = 300.0
ROOF_NEAREST_M = 80.0
NOT_SURFACE = {"multi-storey", "underground", "rooftop"}
MIN_LOT_PIXELS = 100
MIN_ROOF_PIXELS = 50
CHUNK = 10


def stores() -> list[dict]:
    with STORES.open(newline="") as f:
        return [r for r in csv.DictReader(f) if r["chain"] == CHAIN]


def store_id(s: dict) -> str:
    return f'{s["osm_type"]}/{s["osm_id"]}'


def query(chunk: list[dict]) -> str:
    parts = []
    for s in chunk:
        at = f'(around:{FETCH_M},{s["lat"]},{s["lon"]})'
        parts += [f'  way{at}["amenity"="parking"];', f'  relation{at}["amenity"="parking"];',
                  f'  way{at}["building"];', f'  relation{at}["building"];']
    return "[out:json][timeout:300];\n(\n" + "\n".join(parts) + "\n);\nout tags geom;\n"


def fetch(chunk: list[dict]) -> tuple[dict, str]:
    """Overpass answer for a chunk of stores and the day it was retrieved."""
    q = query(chunk)
    path = CACHE / f"{hashlib.sha256(q.encode()).hexdigest()[:16]}.json"
    if path.exists():
        saved = json.loads(path.read_text())
        return saved["answer"], saved["retrieved_on"]
    body = urllib.parse.urlencode({"data": q}).encode()
    last: Exception | None = None
    for attempt in range(8):
        url = OVERPASS_MIRRORS[attempt % len(OVERPASS_MIRRORS)]
        req = urllib.request.Request(url, data=body, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=360) as res:
                answer = json.load(res)
            if "elements" not in answer:
                raise json.JSONDecodeError("no elements", "", 0)
            today = date.today().isoformat()
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps({"retrieved_on": today, "answer": answer}))
            time.sleep(5)  # Overpass usage policy: no rapid queries
            return answer, today
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e
            print(f"  {url}: {e}; retrying", flush=True)
            time.sleep(20 * (attempt + 1))
    raise RuntimeError(f"Overpass failed: {last}")


def outline(store: dict, elements: list[dict]) -> dict:
    """Lot, roof and neighbouring buildings of one store (PROTOCOL.md, "Sample")."""
    lat, lon = float(store["lat"]), float(store["lon"])
    zone = geo.zone_of(lon)
    sx, sy = geo.utm(lat, lon, zone)
    lot, buildings, roof = [], [], None
    nearest = ROOF_NEAREST_M
    for el in elements:
        tags = el.get("tags", {})
        rings = geo.element_rings(el)
        if not rings:
            continue
        flat = geo.project(rings, zone)
        biggest = max(flat, key=lambda r: abs(geo.ring_area(r)))
        cx, cy = geo.ring_centroid(biggest)
        away = math_dist(cx, cy, sx, sy)
        name = f'{el["type"]}/{el["id"]}'
        if tags.get("amenity") == "parking":
            if away <= LOT_CENTROID_M and tags.get("parking") not in NOT_SURFACE:
                lot.append({"osm": name, "rings": rings})
        elif "building" in tags:
            if away > FETCH_M + 200:  # belongs to another store of the chunk
                continue
            buildings.append({"osm": name, "rings": rings})
            if geo.in_polygon(sx, sy, flat):
                roof, nearest = buildings[-1], -1.0
            elif away < nearest:
                roof, nearest = buildings[-1], away
    # Pixels on the 10 m grid of the store's own UTM zone, aligned to multiples of 10 m.
    def count(polys, excluded=None):
        return len(geo.pixels([geo.project(p["rings"], zone) for p in polys], 0.0, 0.0,
                              excluded=[geo.project(p["rings"], zone) for p in excluded or []]))
    lot_px = count(lot, buildings)
    roof_px = count([roof]) if roof else 0
    return {
        "store": store_id(store), "name": store["name"], "state": store["state"],
        "lat": lat, "lon": lon, "zone": zone,
        "lot": sorted(lot, key=lambda p: p["osm"]),
        "roof": roof,
        "buildings": sorted(buildings, key=lambda p: p["osm"]),
        "lot_pixels": lot_px, "roof_pixels": roof_px,
        "enters": lot_px >= MIN_LOT_PIXELS and roof_px >= MIN_ROOF_PIXELS,
    }


def math_dist(x1: float, y1: float, x2: float, y2: float) -> float:
    return ((x1 - x2) ** 2 + (y1 - y2) ** 2) ** 0.5


def main() -> None:
    all_stores = stores()
    out, days = [], set()
    for i in range(0, len(all_stores), CHUNK):
        chunk = all_stores[i:i + CHUNK]
        answer, day = fetch(chunk)
        days.add(day)
        for s in chunk:
            out.append(outline(s, answer["elements"]))
        print(f"{min(i + CHUNK, len(all_stores))}/{len(all_stores)} stores", flush=True)
    DATA.mkdir(exist_ok=True)
    (DATA / "lots.json").write_text(json.dumps(
        {"retrieved_on": sorted(days), "source": "OpenStreetMap via Overpass, ODbL 1.0",
         "stores": out}, separators=(",", ":")) + "\n")
    with (DATA / "lots.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["store", "name", "state", "lat", "lon", "parking_polygons", "lot_pixels",
                    "roof", "roof_pixels", "enters", "retrieved_on"])
        for o in out:
            w.writerow([o["store"], o["name"], o["state"], o["lat"], o["lon"], len(o["lot"]),
                        o["lot_pixels"], o["roof"]["osm"] if o["roof"] else "",
                        o["roof_pixels"], "yes" if o["enters"] else "no", max(days)])
    enters = [o for o in out if o["enters"]]
    lot = sorted(o["lot_pixels"] for o in enters)
    print(f"{len(enters)} of {len(out)} stores enter; lot pixels median {lot[len(lot) // 2]}, "
          f"smallest {lot[0]}, largest {lot[-1]}")
    print("no parking polygon:", sum(not o["lot"] for o in out),
          "| no roof:", sum(o["roof"] is None for o in out))


if __name__ == "__main__":
    main()
