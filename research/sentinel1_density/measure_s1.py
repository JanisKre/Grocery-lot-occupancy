"""How often does Sentinel-1 pass over a store, and at what local time?

For the same 300 stores as the Wayback density measurement
(../imagery_density/data/stores_sample.csv): every Sentinel-1 GRD
acquisition that covers the store point from 2016-01-01 to 2026-09-30, from
the STAC catalogue of the Microsoft Planetary Computer.

Only the catalogue is read: acquisition time, satellite, orbit direction
and relative orbit. No radar image is downloaded and nothing is measured on
a lot. Every answer is cached on disk.

Two acquisitions are comparable only in the same viewing geometry, that is
the same relative orbit; the tables therefore count passes per relative
orbit and keep the orbit direction, which fixes the local time of day.

Usage:  python3 measure_s1.py [--workers 4]
Output: data/s1_store_quarters.csv (one row per store, quarter and relative
        orbit), data/summary.json
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import statistics
import time
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
CACHE = HERE / "cache" / "http"
STORES = HERE.parent / "imagery_density" / "data" / "stores_sample.csv"
SEARCH = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
USER_AGENT = "grocery-lot-occupancy-research/0.1 (Sentinel-1 catalogue density)"
FIRST, LAST = date(2016, 1, 1), date(2026, 9, 30)
WINDOW = (date(2017, 1, 1), LAST)  # quarters reported; 2016 is the year-earlier leg
S1B_LOST = date(2021, 12, 23)  # Sentinel-1B's last day of operation
FIELDS = {
    "include": [
        "id",
        "properties.datetime",
        "properties.platform",
        "properties.sat:orbit_state",
        "properties.sat:relative_orbit",
    ],
    "exclude": ["assets", "links", "geometry", "bbox", "collection",
                "stac_extensions", "stac_version", "type"],
}


def post(body: dict) -> dict:
    raw = json.dumps(body, sort_keys=True).encode()
    key = hashlib.sha1(raw).hexdigest()
    path = CACHE / key[:2] / f"{key}.json"
    if path.exists():
        return json.loads(path.read_text())
    last: Exception | None = None
    for attempt in range(6):
        req = urllib.request.Request(
            SEARCH,
            data=raw,
            headers={"User-Agent": USER_AGENT, "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                payload = json.load(res)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(payload))
            return payload
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e
            time.sleep(3 * 2**attempt)
    raise RuntimeError(f"STAC search failed: {last}")


def passes(lat: float, lon: float) -> list[dict]:
    """Acquisitions over the point, one catalogue query per calendar year."""
    out: dict[str, dict] = {}
    for year in range(FIRST.year, LAST.year + 1):
        end = min(date(year, 12, 31), LAST)
        page = post(
            {
                "collections": ["sentinel-1-grd"],
                "intersects": {"type": "Point", "coordinates": [lon, lat]},
                "datetime": f"{year}-01-01T00:00:00Z/{end.isoformat()}T23:59:59Z",
                "limit": 1000,
                "fields": FIELDS,
            }
        )
        if len(page.get("features", [])) >= 1000:
            raise RuntimeError("more than 1000 acquisitions in a year: page the query")
        for f in page.get("features", []):
            p = f["properties"]
            out[f["id"]] = {
                "at": datetime.fromisoformat(p["datetime"].replace("Z", "+00:00")),
                "platform": p.get("platform", "").upper(),  # the catalogue mixes cases
                "state": p.get("sat:orbit_state", ""),
                "orbit": p.get("sat:relative_orbit"),
            }
    return sorted(out.values(), key=lambda r: r["at"])


def quarter(d: date) -> str:
    return f"{d.year}Q{(d.month - 1) // 3 + 1}"


def quarters(first: date, last: date) -> list[str]:
    out, y, q = [], first.year, (first.month - 1) // 3 + 1
    while date(y, 3 * q - 2, 1) <= last:
        out.append(f"{y}Q{q}")
        y, q = (y, q + 1) if q < 4 else (y + 1, 1)
    return out


def local_solar_hour(at: datetime, lon: float) -> float:
    return ((at.hour + at.minute / 60 + lon / 15) % 24 + 24) % 24


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()

    with STORES.open(newline="") as f:
        stores = list(csv.DictReader(f))
    started = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        results = list(pool.map(lambda s: passes(float(s["lat"]), float(s["lon"])), stores))
    print(f"{len(stores)} stores, {sum(map(len, results))} acquisitions, "
          f"{time.time() - started:.0f}s")

    qs = quarters(*WINDOW)
    rows: list[dict] = []
    per_store: list[dict] = []
    hours = Counter()
    states = Counter()
    platforms = Counter()
    by_year = Counter()
    year_cells: dict[str, list[int]] = defaultdict(list)  # year → passes per store-quarter
    all_orbit_cells: list[int] = []
    orbits_per_store = Counter()
    gaps_across_loss: list[int] = []
    for store, acquisitions in zip(stores, results):
        lon = float(store["lon"])
        osm = f'{store["osm_type"]}/{store["osm_id"]}'
        cell: dict[tuple[str, str, int], set[date]] = defaultdict(set)
        for a in acquisitions:
            day = a["at"].date()
            # One pass can be cut into two overlapping products: count days.
            cell[(quarter(day), a["state"], a["orbit"])].add(day)
            if WINDOW[0] <= day <= WINDOW[1]:
                hours[round(local_solar_hour(a["at"], lon))] += 1
                states[a["state"]] += 1
                platforms[a["platform"]] += 1
                by_year[day.year] += 1
        for (q, state, orbit), days in sorted(cell.items()):
            rows.append({"chain": store["chain"], "osm": osm, "quarter": q,
                         "orbit_state": state, "relative_orbit": orbit, "passes": len(days)})
        # The evening orbit (ascending) with the most passes is the store's series.
        asc = Counter()
        for (q, state, orbit), days in cell.items():
            if state == "ascending":
                asc[orbit] += len(days)
        best = asc.most_common(1)[0][0] if asc else None
        series = {q: len(cell.get((q, "ascending", best), ())) for q in qs}
        earlier = {q: len(cell.get((f"{int(q[:4]) - 1}{q[4:]}", "ascending", best), ()))
                   for q in qs}
        gaps = [
            (b - a).days
            for a, b in zip(*(lambda d: (d, d[1:]))(sorted(
                {x["at"].date() for x in acquisitions
                 if x["state"] == "ascending" and x["orbit"] == best
                 and WINDOW[0] <= x["at"].date() <= WINDOW[1]})))
        ]
        for q in qs:
            year_cells[q[:4]].append(series[q])
            all_orbit_cells.append(sum(
                len(days) for (cq, state, _), days in cell.items()
                if cq == q and state == "ascending"))
        orbits_per_store[len(asc)] += 1
        # Evening passes in any orbit, on either side of the loss of Sentinel-1B.
        evening_days = sorted({a["at"].date() for a in acquisitions if a["state"] == "ascending"})
        before = [d for d in evening_days if d <= S1B_LOST]
        after = [d for d in evening_days if d > S1B_LOST]
        if before and after:
            gaps_across_loss.append((after[0] - before[-1]).days)
        per_store.append({
            "chain": store["chain"],
            "evening_orbit": best,
            "passes_per_quarter": statistics.median(series.values()),
            "quarters_with_3": sum(1 for q in qs if series[q] >= 3),
            "quarters_paired": sum(1 for q in qs if series[q] >= 3 and earlier[q] >= 3),
            "median_gap_days": statistics.median(gaps) if gaps else None,
            "longest_gap_days": max(gaps) if gaps else None,
        })

    DATA.mkdir(exist_ok=True)
    with (DATA / "s1_store_quarters.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)

    chains: dict[str, dict] = {}
    for chain in sorted({s["chain"] for s in stores}):
        mine = [p for p in per_store if p["chain"] == chain]
        covered = [p for p in mine if p["evening_orbit"] is not None]
        chains[chain] = {
            "stores": len(mine),
            "stores_with_evening_orbit": len(covered),
            "median_evening_passes_per_quarter": statistics.median(
                p["passes_per_quarter"] for p in covered),
            "median_quarters_with_3_passes": statistics.median(
                p["quarters_with_3"] for p in covered),
            "median_quarters_paired_a_year_apart": statistics.median(
                p["quarters_paired"] for p in covered),
            "median_gap_days": statistics.median(
                p["median_gap_days"] for p in covered if p["median_gap_days"]),
            "median_longest_gap_days": statistics.median(
                p["longest_gap_days"] for p in covered if p["longest_gap_days"]),
            # The medians hide a tail: where Sentinel-1B flew the evening
            # orbit, passes stop in December 2021 for months or years.
            "stores_longest_gap_over_90_days": sum(
                1 for p in covered if (p["longest_gap_days"] or 0) > 90),
            "stores_longest_gap_over_365_days": sum(
                1 for p in covered if (p["longest_gap_days"] or 0) > 365),
            "stores_under_30_paired_quarters": sum(
                1 for p in covered if p["quarters_paired"] < 30),
            "paired_quarters_p10": sorted(p["quarters_paired"] for p in covered)[
                len(covered) // 10],
        }
    summary = {
        "window": [d.isoformat() for d in WINDOW],
        "quarters": len(qs),
        "retrieved_on": date.today().isoformat(),
        "acquisitions_in_window": sum(states.values()),
        "orbit_state": dict(states),
        "platform": dict(platforms),
        "local_solar_hour": {str(h): n for h, n in sorted(hours.items())},
        "acquisitions_per_year": {str(y): n for y, n in sorted(by_year.items())},
        "evening_orbit_by_year": {
            y: {
                "mean_passes_per_quarter": round(statistics.mean(v), 1),
                "share_store_quarters_with_3": round(sum(n >= 3 for n in v) / len(v), 3),
            }
            for y, v in sorted(year_cells.items())
        },
        "evening_orbit_all": (lambda v: {
            "mean_passes_per_quarter": round(statistics.mean(v), 2),
            "mean_passes_per_year": round(4 * statistics.mean(v), 1),
            "share_store_quarters_with_3": round(sum(n >= 3 for n in v) / len(v), 3),
            "share_store_quarters_with_none": round(sum(n == 0 for n in v) / len(v), 3),
        })([n for v in year_cells.values() for n in v]),
        "all_ascending_orbits_mean_passes_per_quarter": round(
            statistics.mean(all_orbit_cells), 2),
        "stores_by_number_of_ascending_orbits": {
            str(k): n for k, n in sorted(orbits_per_store.items())},
        "gap_in_evening_passes_across_2021-12-23": {
            "stores": len(gaps_across_loss),
            "median_days": statistics.median(gaps_across_loss),
            "longest_days": max(gaps_across_loss),
            "stores_over_48_days": sum(g > 48 for g in gaps_across_loss),
            "stores_over_90_days": sum(g > 90 for g in gaps_across_loss),
            "stores_over_180_days": sum(g > 180 for g in gaps_across_loss),
        },
        "chains": chains,
    }
    (DATA / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
