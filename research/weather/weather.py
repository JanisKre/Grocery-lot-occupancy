"""Weather per store and capture day from NOAA GHCN-Daily.

A robustness check, not part of the primary measure: does the change in fill
hold when images after rain or snow, or on very hot or cold days, are set
against each other? The scene-adjusted measure removes the weather another
way (../SPECIFICATION.md, section 4).

    python3 weather.py --images images.csv --out weather.csv --plan   no request
    python3 weather.py --images images.csv --out weather.csv

Input: columns store, lat, lon, captured_at (the images file of
../measurement/fill.py has them). Output, one row per store and day:

    prcp_mm, tmax_c, tmin_c, snow_mm (fallen), snwd_mm (lying)
    and per value its station, distance and day basis

Per value the nearest station within 40 km that reported it is used, one
with a midnight-to-midnight day (airports, WBAN stations) before any
other. Observer stations mostly read their instruments in the morning, so
their "day" is largely the day before: such values carry the basis
"observer". Only stations that report temperature are asked; that leaves
out the many volunteers who measure rain alone.
Values that failed NOAA's quality checks are left out. A value nobody
reported stays empty.

One request per half-degree cell for its stations and one per cell and day
for the values, cached in cache/; `retrieved_on` in the output says when. More than --max-requests are refused.
Standard library only.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent

SERVICE = "https://www.ncei.noaa.gov/access/services/data/v1"
SEARCH = "https://www.ncei.noaa.gov/access/services/search/v1/data"
MAX_STATIONS = 100
CACHE = HERE / "cache"
RETRIEVED = CACHE / "retrieved.csv"
CELL = 0.5
MARGIN = 0.4  # degrees around a cell: 40 km fits up to 26° from the pole
MAX_KM = 40.0
PAUSE = 0.3
# GHCN element -> output column; with units=metric: mm and °C.
ELEMENTS = {"PRCP": "prcp_mm", "TMAX": "tmax_c", "TMIN": "tmin_c",
            "SNOW": "snow_mm", "SNWD": "snwd_mm"}
COLUMNS = ["store", "captured_at"] + [
    c for v in ELEMENTS.values() for c in (v, f"{v}_station", f"{v}_km", f"{v}_day")
] + ["retrieved_on"]


@dataclass(frozen=True)
class Reading:
    station: str
    lat: float
    lon: float
    element: str
    value: float
    midnight: bool


Cell = tuple[int, int]


def cell_of(lat: float, lon: float) -> Cell:
    return math.floor(lat / CELL), math.floor(lon / CELL)


def search_url(cell: Cell) -> str:
    south, west = cell[0] * CELL, cell[1] * CELL
    # Longitude degrees shrink with latitude; widen the box accordingly.
    wide = MARGIN / math.cos(math.radians(min(80.0, abs(south) + CELL)))
    box = (south + CELL + MARGIN, west - wide, south - MARGIN, west + CELL + wide)
    return SEARCH + "?" + urllib.parse.urlencode({
        "dataset": "daily-summaries", "bbox": ",".join(f"{v:.3f}" for v in box),
        "dataTypes": "TMAX", "startDate": "2016-01-01T00:00:00",
        "endDate": "2026-12-31T00:00:00", "limit": MAX_STATIONS,
    }, safe=",:")


def parse_stations(text: str) -> list[str]:
    answer = json.loads(text)
    if answer["count"] > len(answer["results"]):
        raise ValueError(f"{answer['count']} stations, more than one page")
    return sorted({s["id"] for r in answer["results"] for s in r["stations"]})


def values_url(stations: list[str], day: date) -> str:
    return SERVICE + "?" + urllib.parse.urlencode({
        "dataset": "daily-summaries", "stations": ",".join(stations),
        "startDate": day.isoformat(), "endDate": day.isoformat(),
        "dataTypes": ",".join(ELEMENTS), "units": "metric", "format": "csv",
        "includeAttributes": "true", "includeStationLocation": "1",
    }, safe=",")


def parse(text: str, day: date) -> list[Reading]:
    """Readings that passed the quality checks.

    Attributes are "measurement, quality, source[, time]": a quality flag
    means a failed check.
    """
    reader = csv.DictReader(io.StringIO(text))
    if not text.strip():
        return []
    if "STATION" not in (reader.fieldnames or []):
        raise ValueError("not a GHCN-Daily answer")
    out = []
    for row in reader:
        if row["STATION"].startswith("USS"):
            continue  # SNOTEL: snowpack sites high in the mountains
        if row["DATE"] != day.isoformat() or not row["LATITUDE"] or not row["LONGITUDE"]:
            continue
        for element in ELEMENTS:
            raw = (row.get(element) or "").strip()
            if not raw:
                continue
            flags = (row.get(f"{element}_ATTRIBUTES") or "").split(",") + [""] * 4
            if flags[1].strip():
                continue
            out.append(Reading(
                row["STATION"], float(row["LATITUDE"]), float(row["LONGITUDE"]), element,
                float(raw),
                flags[3].strip() == "2400" or row["STATION"].startswith("USW"),
            ))
    return out


def km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371.0088 * math.asin(math.sqrt(h))


def covariates(lat: float, lon: float, readings: list[Reading]) -> dict[str, str]:
    out = {}
    for element, column in ELEMENTS.items():
        near = [
            (not r.midnight, d, r.station, r)
            for r in readings if r.element == element
            and (d := km(lat, lon, r.lat, r.lon)) <= MAX_KM
        ]
        if not near:
            continue
        _, distance, station, best = min(near, key=lambda n: n[:3])
        out[column] = f"{best.value:g}"
        out[f"{column}_station"] = station
        out[f"{column}_km"] = f"{distance:.1f}"
        out[f"{column}_day"] = "midnight" if best.midnight else "observer"
    return out


def stations_path(cell: Cell) -> Path:
    return CACHE / f"stations_{cell[0]}_{cell[1]}.json"


def values_path(cell: Cell, day: date) -> Path:
    return CACHE / f"values_{cell[0]}_{cell[1]}_{day}.csv"


def requests_needed(groups: set[tuple[Cell, date]]) -> int:
    cells = {c for c, _ in groups}
    return sum(not stations_path(c).exists() for c in cells) + sum(
        not values_path(c, d).exists() for c, d in groups
    )


def ask(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "lot-occupancy-research"})
    with urllib.request.urlopen(request, timeout=60) as answer:
        text = answer.read().decode("utf-8")
    time.sleep(PAUSE)
    return text


def keep(path: Path, text: str) -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    new = not RETRIEVED.exists()
    with RETRIEVED.open("a", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        if new:
            w.writerow(["answer", "retrieved_on"])
        w.writerow([path.stem, date.today()])


def retrieved_on() -> dict[str, str]:
    if not RETRIEVED.exists():
        return {}
    with RETRIEVED.open(encoding="utf-8", newline="") as f:
        return {r["answer"]: r["retrieved_on"] for r in csv.DictReader(f)}


def fetch(cell: Cell, day: date) -> list[Reading]:
    path = stations_path(cell)
    if not path.exists():
        keep(path, json.dumps(parse_stations(ask(search_url(cell)))))
    stations = json.loads(path.read_text(encoding="utf-8"))
    if not stations:
        return []
    path = values_path(cell, day)
    if not path.exists():
        text = ask(values_url(stations, day))
        parse(text, day)  # an error page is not kept
        keep(path, text)
    return parse(path.read_text(encoding="utf-8"), day)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--images", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--plan", action="store_true", help="only count the requests")
    ap.add_argument("--max-requests", type=int, default=500)
    args = ap.parse_args()
    with args.images.open(encoding="utf-8", newline="") as f:
        wanted = sorted({
            (r["store"], date.fromisoformat(r["captured_at"]), float(r["lat"]), float(r["lon"]))
            for r in csv.DictReader(f)
        })
    groups = {(cell_of(lat, lon), day) for _, day, lat, lon in wanted}
    missing = requests_needed(groups)
    print(f"{len(wanted)} store-days, {len(groups)} cells and days, {missing} requests")
    if args.plan:
        return 0
    if missing > args.max_requests:
        ap.error(f"more than {args.max_requests} requests; raise --max-requests on purpose")
    readings = {g: fetch(*g) for g in sorted(groups)}
    read_on = retrieved_on()
    with args.out.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, COLUMNS, lineterminator="\n", restval="")
        w.writeheader()
        for store, day, lat, lon in wanted:
            answer = values_path(cell_of(lat, lon), day).stem
            w.writerow({"store": store, "captured_at": day.isoformat(),
                        "retrieved_on": read_on.get(answer, ""),
                        **covariates(lat, lon, readings[(cell_of(lat, lon), day)])})
    return 0


if __name__ == "__main__":
    sys.exit(main())
