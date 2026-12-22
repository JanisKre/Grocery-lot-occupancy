"""Do Sentinel-1 passes exist for the validation checks V2 and V4?

Counts evening passes (ascending orbit, about 18:00 local solar time) that
fall on a day the chain is closed (300 stores of Walmart, Kroger, Costco)
and inside the King Soopers strike windows (every King Soopers store in
OSM). Catalogue only, as ../sentinel1_density/measure_s1.py; its cache is
reused for the 300 stores.

Usage:  python3 s1_windows.py   → prints tables, writes data/s1_windows.json
"""

from __future__ import annotations

import csv
import json
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "sentinel1_density"))
sys.path.insert(0, str(HERE))

from measure_s1 import STORES, passes  # noqa: E402
from windows import STRIKES, closed_on  # noqa: E402

DATA = HERE / "data"


def read(path: Path) -> list[dict]:
    with path.open(newline="") as f:
        return list(csv.DictReader(f))


def evening(store: dict) -> list[tuple]:
    """(local day, relative orbit) of every ascending pass over the store."""
    lon = float(store["lon"])
    out = []
    for a in passes(float(store["lat"]), lon):
        if a["state"] != "ascending":
            continue
        # The pass is at about 18:00 local solar time, which is the next day
        # in UTC for the western half of the country: use the local day.
        local = a["at"] + timedelta(hours=lon / 15)
        out.append((local.date(), a["orbit"]))
    return sorted(set(out))


def main() -> None:
    out: dict = {}

    stores = read(STORES)
    with ThreadPoolExecutor(max_workers=4) as pool:
        series = list(pool.map(evening, stores))
    print("V2: evening passes on days the chain is closed, 2016-01 to 2026-09")
    out["closed_days"] = {}
    for chain in sorted({s["chain"] for s in stores}):
        hits = Counter()
        with_hit = 0
        n = 0
        for store, days in zip(stores, series):
            if store["chain"] != chain:
                continue
            n += 1
            mine = [closed_on(chain, d) for d, _ in days]
            mine = [m for m in mine if m]
            hits.update(mine)
            with_hit += bool(mine)
        out["closed_days"][chain] = {
            "stores": n,
            "passes_on_closed_days": sum(hits.values()),
            "stores_with_one": with_hit,
            "by_day": dict(sorted(hits.items())),
        }
        print(f"  {chain}: {sum(hits.values())} passes at {with_hit} of {n} stores; "
              f"{dict(sorted(hits.items()))}")

    ks = read(DATA / "king_soopers_stores.csv")
    with ThreadPoolExecutor(max_workers=4) as pool:
        ks_series = list(pool.map(evening, ks))
    out["strikes"] = {"stores": len(ks)}
    print(f"V4: evening passes at {len(ks)} King Soopers stores inside a strike window")
    for label, (first, last) in STRIKES.items():
        inside = with_ref = stores_hit = stores_ref = 0
        for days in ks_series:
            have = {(d, o) for d, o in days}
            mine = [(d, o) for d, o in days if first <= d <= last]
            inside += len(mine)
            stores_hit += bool(mine)
            # Reference: the same orbit within six days of the same date a
            # year earlier (the repeat cycle is 6 or 12 days).
            refs = 0
            for d, o in mine:
                year_ago = d - timedelta(days=364)
                if any((year_ago + timedelta(days=k), o) in have for k in range(-6, 7)):
                    refs += 1
            with_ref += refs
            stores_ref += bool(refs)
        out["strikes"][label] = {
            "window": [first.isoformat(), last.isoformat()],
            "passes": inside,
            "stores_with_one": stores_hit,
            "passes_with_same_orbit_a_year_earlier": with_ref,
            "stores_with_such_a_pass": stores_ref,
        }
        print(f"  {label} ({first} to {last}): {inside} passes at {stores_hit} stores; "
              f"{with_ref} passes at {stores_ref} stores have a pass in the same orbit "
              f"a year earlier")
    # Evening passes on either side of the 2022 strike, over all stores.
    first = STRIKES["2022"][0]
    last_before = Counter(max(d for d, _ in days if d < first).isoformat() for days in ks_series)
    next_after = Counter(min(d for d, _ in days if d >= first).isoformat() for days in ks_series)
    out["strikes"]["evening_passes_around_2022"] = {
        "last_before": dict(last_before), "first_from_strike_start": dict(next_after)}
    print(f"  last evening pass before the 2022 strike: {dict(last_before)}; "
          f"next: {dict(next_after)}")
    (DATA / "s1_windows.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
