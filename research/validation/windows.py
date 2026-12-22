"""Do archive images exist for the validation checks V2 and V4?

V2 (closed days): images taken on a day the chain's stores are closed must
show a near-empty lot. V4 (known shocks): images taken during a strike must
show fewer cars than the same store a year earlier.

This script only counts the images that fall into those windows, from
Wayback metadata that is already measured. Nothing is counted on a lot.

Inputs:
  ../imagery_density/data/scenes.csv         300 stores of Walmart, Kroger, Costco
  data/king_soopers_scenes.csv               every King Soopers store in OSM
      (python3 ../imagery_density/measure_density.py
         --stores ../validation/data/king_soopers_stores.csv
         --out ../validation/data/king_soopers_scenes.csv
         --status ../validation/data/king_soopers_status.csv)

Usage:  python3 windows.py   → prints tables, writes data/windows.json
"""

from __future__ import annotations

import csv
import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
SCENES = HERE.parent / "imagery_density" / "data" / "scenes.csv"
STORES_ALL = HERE.parent / "imagery_density" / "data" / "stores_all.csv"
USABLE_MAX_M = 0.35

# Days on which all stores of a chain are closed. Christmas Day for all
# three; Costco's further closing days as the company lists them; Walmart
# has closed on Thanksgiving since 2020. To be confirmed against the
# companies' holiday hours when the protocol is frozen.
CLOSED = {
    "costco": {"New Year's Day", "Easter", "Memorial Day", "Independence Day",
               "Labor Day", "Thanksgiving", "Christmas"},
    "walmart": {"Christmas", "Thanksgiving from 2020"},
    "kroger": {"Christmas"},
}
# First of January is also where sources put images of unknown day
# (imagery_density/README.md): those images prove nothing and are left out.
NOMINAL = {"New Year's Day"}

# King Soopers strikes (Denver area). Start dates verified; the 2022 strike
# ended after about ten days, the 2025 strike was called for two weeks.
STRIKES = {
    "2022": (date(2022, 1, 12), date(2022, 1, 21)),
    "2025": (date(2025, 2, 6), date(2025, 2, 17)),
}


def easter(y: int) -> date:
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    g = (b - (b + 8) // 25 + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    m_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * m_) // 451
    month = (h + m_ - 7 * m + 114) // 31
    return date(y, month, (h + m_ - 7 * m + 114) % 31 + 1)


def nth_weekday(y: int, month: int, weekday: int, n: int) -> date:
    d = date(y, month, 1)
    return d + timedelta((weekday - d.weekday()) % 7 + 7 * (n - 1))


def last_weekday(y: int, month: int, weekday: int) -> date:
    d = date(y, month + 1, 1) - timedelta(1)
    return d - timedelta((d.weekday() - weekday) % 7)


def holidays(y: int) -> dict[date, str]:
    return {
        date(y, 1, 1): "New Year's Day",
        easter(y): "Easter",
        last_weekday(y, 5, 0): "Memorial Day",
        date(y, 7, 4): "Independence Day",
        nth_weekday(y, 9, 0, 1): "Labor Day",
        nth_weekday(y, 11, 3, 4): "Thanksgiving",
        date(y, 12, 25): "Christmas",
    }


def closed_on(chain: str, day: date) -> str | None:
    name = holidays(day.year).get(day)
    if name is None or name in NOMINAL:
        return None
    if name in CLOSED[chain]:
        return name
    if name == "Thanksgiving" and day.year >= 2020 and "Thanksgiving from 2020" in CLOSED[chain]:
        return name
    return None


def usable(row: dict) -> bool:
    return bool(row["captured_at"]) and bool(row["resolution_m"]) and (
        float(row["resolution_m"]) <= USABLE_MAX_M
    )


def read(path: Path) -> list[dict]:
    with path.open(newline="") as f:
        return list(csv.DictReader(f))


def main() -> None:
    out: dict = {}

    # ---- V2: closed days, in the 300-store sample
    scenes = [r for r in read(SCENES) if usable(r)]
    in_osm = Counter(r["chain"] for r in read(STORES_ALL))
    measured = {c: len({r["osm"] for r in read(SCENES) if r["chain"] == c}) for c in in_osm}
    hits: dict[str, Counter] = defaultdict(Counter)
    for r in scenes:
        name = closed_on(r["chain"], date.fromisoformat(r["captured_at"]))
        if name:
            hits[r["chain"]][name] += 1
    print("V2: usable images (0.35 m or finer) on days the chain is closed")
    out["closed_days"] = {}
    for chain in sorted(in_osm):
        n = sum(hits[chain].values())
        scale = in_osm[chain] / measured[chain]
        out["closed_days"][chain] = {
            "stores_measured": measured[chain],
            "usable_images": sum(1 for r in scenes if r["chain"] == chain),
            "on_closed_days": n,
            "by_day": dict(sorted(hits[chain].items())),
            "scaled_to_all_stores": round(n * scale),
        }
        print(f"  {chain}: {n} of {out['closed_days'][chain]['usable_images']} usable images "
              f"at {measured[chain]} stores → about {round(n * scale)} at all "
              f"{in_osm[chain]} stores; {dict(sorted(hits[chain].items()))}")

    # ---- V4: strike windows at King Soopers
    ks_path = DATA / "king_soopers_scenes.csv"
    if ks_path.exists():
        ks_all = read(ks_path)
        ks = [r for r in ks_all if r["captured_at"] and r["resolution_m"]]
        stores = {r["osm"] for r in ks_all}
        in_window = [
            r for r in ks
            if usable(r) and date(2017, 1, 1) <= date.fromisoformat(r["captured_at"])
            <= date(2026, 9, 30)
        ]
        out["strikes"] = {
            "stores": len(stores),
            "usable_images_2017_to_2026_09": len(in_window),
            "usable_per_store_and_year": round(len(in_window) / len(stores) / 9.75, 2),
        }
        print(f"V4: images at {len(stores)} King Soopers stores inside a strike window "
              f"({len(in_window)} usable images 2017-01 to 2026-09)")
        for label, (first, last) in STRIKES.items():
            inside = [r for r in ks if first <= date.fromisoformat(r["captured_at"]) <= last]
            entry: dict = {"window": [first.isoformat(), last.isoformat()]}
            # 0.35 m: the current detector. 0.50 m: a detector retrained for
            # satellite scenes (imagery_density/README.md, "What follows").
            for limit in (USABLE_MAX_M, 0.50):
                good = [r for r in inside if float(r["resolution_m"]) <= limit]
                # The comparison: the same store, same season, a year apart.
                reference = 0
                for r in good:
                    day = date.fromisoformat(r["captured_at"])
                    reference += any(
                        o["osm"] == r["osm"]
                        and float(o["resolution_m"]) <= limit
                        and 300 <= abs((date.fromisoformat(o["captured_at"]) - day).days) <= 430
                        for o in ks
                    )
                entry[f"up_to_{limit:.2f}_m"] = {
                    "images": len(good),
                    "stores": len({r["osm"] for r in good}),
                    "with_reference_a_year_apart": reference,
                    "scenes": dict(sorted(Counter(
                        f'{r["captured_at"]} {r["sensor"]} {r["resolution_m"]} m' for r in good
                    ).items())),
                }
                print(f"  {label} ({first} to {last}), up to {limit:.2f} m: {len(good)} images at "
                      f"{len({r['osm'] for r in good})} stores, {reference} with an image of the "
                      f"same store about a year apart")
            out["strikes"][label] = entry
    (DATA / "windows.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
