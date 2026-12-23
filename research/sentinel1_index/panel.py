"""Stores, passes and pairing rules of the Sentinel-1 index (PROTOCOL.md).

No pixel value enters here. The pilot's modules are reused by import; their
caches are redirected to this folder, so the pilot is never written to.
"""

from __future__ import annotations

import csv
import json
import math
import random
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
RESEARCH = HERE.parent
DATA = HERE / "data"
CACHE = HERE / "cache"
for folder in ("validation", "measurement", "sentinel1_pilot"):
    if str(RESEARCH / folder) not in sys.path:
        sys.path.append(str(RESEARCH / folder))

import extract  # noqa: E402  (pilot)
import lots  # noqa: E402  (pilot)
import rtc  # noqa: E402  (pilot)
from windows import holidays, nth_weekday  # noqa: E402

rtc.CACHE = CACHE
lots.CACHE = CACHE / "overpass"
extract.WINDOWS = CACHE / "windows"

STORES = RESEARCH.parent / "datasets" / "data" / "retail_stores_us_all.csv"
FIRMS = STORES.parent / "firms.csv"
KING_SOOPERS = RESEARCH / "validation" / "data" / "king_soopers_stores.csv"
SEED = 20261221
NEIGHBOUR_M = 300.0
CONTROL_KM = 15.0
STRIKE = (date(2025, 2, 6), date(2025, 2, 17))
STRIKE_YEARS = (date(2022, 8, 1), date(2026, 9, 30))
EVENING, MORNING = "ascending", "descending"


# ---------------------------------------------------------------------- stores


def metres(a: dict, b: dict) -> float:
    """Distance of two stores, flat approximation (good to 0.1 % below 50 km)."""
    dy = (a["lat"] - b["lat"]) * 111_195
    dx = (a["lon"] - b["lon"]) * 111_195 * math.cos(math.radians((a["lat"] + b["lat"]) / 2))
    return math.hypot(dx, dy)


class Near:
    """Finds stores within a radius (metres, up to 20 km)."""

    CELL = 0.3  # degrees

    def __init__(self, stores: list[dict]):
        self.cells: dict[tuple[int, int], list[dict]] = defaultdict(list)
        for s in stores:
            self.cells[self._cell(s)].append(s)

    def _cell(self, s: dict) -> tuple[int, int]:
        return math.floor(s["lat"] / self.CELL), math.floor(s["lon"] / self.CELL)

    def within(self, s: dict, radius: float):
        r, c = self._cell(s)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for o in self.cells.get((r + i, c + j), ()):
                    if metres(s, o) <= radius:
                        yield o


def read_stores(path: Path = STORES) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as f:
        return [{"ticker": r["ticker"], "name": r["name"], "state": r["state"],
                 "osm_type": r["osm_type"], "osm_id": r["osm_id"],
                 "lat": float(r["lat"]), "lon": float(r["lon"])}
                for r in csv.DictReader(f)]


def alone(stores: list[dict], near: Near) -> list[dict]:
    """Stores without another firm's store within NEIGHBOUR_M."""
    return [s for s in stores
            if all(o["ticker"] == s["ticker"] for o in near.within(s, NEIGHBOUR_M))]


def drawn(stores: list[dict], ticker: str, n: int) -> list[dict]:
    """The first n stores of the firm's fixed random order."""
    mine = sorted((s for s in stores if s["ticker"] == ticker), key=lots.store_id)
    random.Random(f"{SEED} {ticker}").shuffle(mine)
    return mine[:n]


def control_tickers() -> set[str]:
    """The candidate firms outside food and consumables."""
    with FIRMS.open(encoding="utf-8", newline="") as f:
        return {r["ticker"] for r in csv.DictReader(f) if r["segment"] != "food_consumables"}


def strike_stores(stores: list[dict], near: Near) -> list[dict]:
    """King Soopers and the controls near them, with their group."""
    with KING_SOOPERS.open(encoding="utf-8", newline="") as f:
        ks = [{"ticker": "KR", "name": r["name"], "state": r["state"],
               "osm_type": r["osm_type"], "osm_id": r["osm_id"],
               "lat": float(r["lat"]), "lon": float(r["lon"])} for r in csv.DictReader(f)]
    around = Near(ks)
    others = control_tickers()
    controls = [s for s in stores if s["ticker"] in others
                and any(True for _ in around.within(s, CONTROL_KM * 1000))]
    return ([{**s, "group": "strike"} for s in alone(ks, near)]
            + [{**s, "group": "control"} for s in alone(controls, near)])


# ---------------------------------------------------------------------- passes


def left_out(day: date) -> bool:
    """A holiday of the protocol, the same list for every chain."""
    thanksgiving = nth_weekday(day.year, 11, 3, 4)
    return (day in holidays(day.year) or day == thanksgiving + timedelta(1)
            or (day.month, day.day) in ((12, 24), (12, 31)))


def main_orbit(passes: list[tuple[date, str, int]], state: str) -> int | None:
    """The relative orbit of that direction with the most passes."""
    counts = Counter(orbit for _, s, orbit in set(passes) if s == state)
    return min(counts, key=lambda o: (-counts[o], o)) if counts else None


def wanted(passes: list[tuple[date, str, int]], state: str, first: date, last: date,
           every_orbit: bool = False) -> list[tuple[date, int]]:
    """(local day, orbit) of the passes to read."""
    only = None if every_orbit else main_orbit(passes, state)
    return sorted({(d, o) for d, s, o in passes
                   if s == state and (every_orbit or o == only)
                   and first <= d <= last and not left_out(d)})


def catalogue(store: dict, first: date, last: date) -> dict[tuple[date, int], list[dict]]:
    """Products per pass from the catalogue; as the pilot's, for some years only."""
    out: dict[tuple[date, int], list[dict]] = {}
    for year in range(first.year, last.year + 1):
        for p in rtc.search(store["lat"], store["lon"], year):
            if p["orbit"] is not None and p["vv"]:
                key = (rtc.local_day(p["at"], store["lon"]), p["orbit"])
                out.setdefault(key, []).append(p)
    for products in out.values():
        products.sort(key=lambda p: p["id"])
    return out


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, indent=1) + "\n", encoding="utf-8")
    tmp.replace(path)
