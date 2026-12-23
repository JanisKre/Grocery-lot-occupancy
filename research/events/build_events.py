"""Writes data/events.csv: days on which lots must look different.

Three kinds, 2016-01-01 to 2026-09-30:

- closed: days all stores of a chain are closed;
- strike: the two King Soopers strikes;
- hurricane: every landfall of a hurricane of 96 kt or more (category 3) on
  the US mainland, taken by rule from NHC's best-track file HURDAT2, one row
  per storm at its strongest such landfall. The window runs from the day
  before to three days after, the affected stores lie within 100 km.

`verified` is "yes" only if the date was read at the source named in the
row. Rows with "no" rest on general knowledge and need a source first.

    python3 build_events.py     downloads the last 900 kB of HURDAT2 once

Standard library only.
"""

from __future__ import annotations

import csv
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "validation"))

from windows import holidays  # noqa: E402

FIRST, LAST = date(2016, 1, 1), date(2026, 9, 30)
HURDAT2 = "https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2025-092326.txt"
CACHE = HERE / "cache" / "hurdat2_tail.txt"
RETRIEVED = HERE / "data" / "retrieved.json"
MAJOR_KT = 96
STORM_DAYS = (1, 3)
STORM_KM = 100
COLUMNS = ["event_id", "kind", "tickers", "chain", "start", "end", "lat", "lon", "radius_km",
           "control", "verified", "source", "note"]

COSTCO = "https://www.gobankingrates.com/saving-money/holiday/costco-holiday-hours/"
WALMART_2021 = ("https://corporate.walmart.com/news/2021/06/04/"
                "walmart-to-close-all-u-s-store-locations-for-thanksgiving-day")
WALMART_2023 = "https://www.foxbusiness.com/retail/walmart-close-stores-thanksgiving-fourth-consecutive-year"
WALMART_2024 = ("https://www.timeout.com/usa/news/"
                "all-walmart-stores-will-be-closed-for-24-hours-next-month-100824")
THANKSGIVING = {2020: WALMART_2023, 2021: WALMART_2021, 2022: WALMART_2023,
                2023: WALMART_2023, 2024: WALMART_2024}

STRIKES = [
    {
        "event_id": "strike-king-soopers-2022", "kind": "strike", "tickers": "KR",
        "chain": "King Soopers", "start": "2022-01-12", "end": "2022-01-20",
        "lat": 39.74, "lon": -104.99, "radius_km": 60, "control": "other-firms", "verified": "yes",
        "source": "https://www.nbcnews.com/business/kroger-workers-strike-colorado-ends-10-days-tentative-deal-reached-rcna13053",
        "note": "Ended by the agreement of 21 January, which is left out. 78 stores by most reports, "
                "87 by one; which stores is not known, the circle around Denver stands in for the list",
    },
    {
        "event_id": "strike-king-soopers-2025", "kind": "strike", "tickers": "KR",
        "chain": "King Soopers", "start": "2025-02-06", "end": "2025-02-17",
        "lat": 39.74, "lon": -104.99, "radius_km": 60, "control": "other-firms", "verified": "yes",
        "source": "https://coloradosun.com/2025/02/18/king-soopers-grocery-workers-end-strike/",
        "note": "77 stores in the Denver area, two in Pueblo a day later (outside the circle); "
                "which stores is not known. Held-out period: fill only, no outcome",
    },
]


def closing_days() -> list[dict]:
    out = []
    for year in range(FIRST.year, LAST.year + 1):
        for day, name in sorted(holidays(year).items()):
            if not FIRST <= day <= LAST or name == "New Year's Day":
                continue  # 1 January is also how sources write "day unknown"
            for ticker in ("COST", "WMT", "KR"):
                source, verified, note = "", "no", "general knowledge, not read at a source"
                if ticker == "COST":
                    if year == 2026:
                        source, verified, note = COSTCO, "yes", "press list for 2026"
                elif name == "Thanksgiving":
                    if ticker == "KR" or year < 2020:
                        continue
                    if year in THANKSGIVING:
                        source, verified, note = THANKSGIVING[year], "yes", ""
                elif name != "Christmas":
                    continue
                out.append({
                    "event_id": f"closed-{ticker}-{day}", "kind": "closed", "tickers": ticker,
                    "start": day.isoformat(), "end": day.isoformat(), "control": "other-firms",
                    "verified": verified, "source": source, "note": f"{name}. {note}".strip(),
                })
    return out


def on_us_mainland(lat: float, lon: float) -> bool:
    """Good for landfall points only: leaves out Cuba, Mexico, the Bahamas."""
    return (24.5 <= lat < 31 and -97.6 <= lon <= -79.9 and not (lat < 25.9 and lon < -90)) or (
        lat >= 31 and -84 <= lon <= -66
    )


def landfalls(text: str) -> list[dict]:
    """One row per storm: its strongest major landfall on the US mainland."""
    best: dict[str, dict] = {}
    storm = None
    for line in text.splitlines():
        cells = [c.strip() for c in line.split(",")]
        if re.fullmatch(r"AL\d{6}", cells[0]):
            storm = cells
            continue
        if storm is None or len(cells) < 7 or cells[2] != "L" or cells[3] != "HU":
            continue
        utc = datetime.strptime(cells[0] + cells[1], "%Y%m%d%H%M")
        lat = float(cells[4][:-1]) * (1 if cells[4][-1] == "N" else -1)
        lon = float(cells[5][:-1]) * (1 if cells[5][-1] == "E" else -1)
        wind = int(cells[6])
        if not FIRST <= utc.date() <= LAST or wind < MAJOR_KT or not on_us_mainland(lat, lon):
            continue
        # Daylight time, June to October: central west of the Apalachicola.
        day = (utc - timedelta(hours=5 if lon < -85.2 else 4)).date()
        if storm[0] in best and best[storm[0]]["wind"] >= wind:
            continue
        best[storm[0]] = {"id": storm[0], "name": storm[1].title(), "utc": utc, "day": day,
                          "lat": lat, "lon": lon, "wind": wind}
    return sorted(best.values(), key=lambda s: s["utc"])


def hurricanes(text: str) -> list[dict]:
    return [{
        "event_id": f"hurricane-{s['name'].lower()}-{s['day'].year}", "kind": "hurricane",
        "tickers": "*", "start": (s["day"] - timedelta(STORM_DAYS[0])).isoformat(),
        "end": (s["day"] + timedelta(STORM_DAYS[1])).isoformat(),
        "lat": s["lat"], "lon": s["lon"], "radius_km": STORM_KM, "control": "same-firm-elsewhere",
        "verified": "yes", "source": HURDAT2,
        "note": f"{s['id']}, landfall {s['utc']:%Y-%m-%d %H:%M} UTC, {s['wind']} kt; "
                "which stores closed is not known",
    } for s in landfalls(text)]


def best_track() -> str:
    if not CACHE.exists():
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(
            HURDAT2, headers={"Range": "bytes=-900000", "User-Agent": "lot-occupancy-research"}
        )
        with urllib.request.urlopen(request, timeout=60) as answer:
            if answer.status != 206:
                raise RuntimeError("the server did not send the part asked for")
            CACHE.write_bytes(answer.read())
        RETRIEVED.write_text(json.dumps(
            {"url": HURDAT2, "part": "last 900,000 bytes",
             "retrieved_on": date.today().isoformat()}, indent=2) + "\n")
    return CACHE.read_text(encoding="ascii", errors="replace")


def main() -> int:
    text = best_track()
    rows = closing_days() + STRIKES + hurricanes(text)
    with (HERE / "data" / "events.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, COLUMNS, lineterminator="\n", restval="")
        w.writeheader()
        w.writerows(rows)
    kinds = {k: sum(r["kind"] == k for r in rows) for k in ("closed", "strike", "hurricane")}
    print(kinds, sum(r["verified"] == "yes" for r in rows), "verified")
    return 0


if __name__ == "__main__":
    sys.exit(main())
