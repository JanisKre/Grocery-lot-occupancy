"""Which stores and passes would be read? Outlines and catalogue only, no pixel.

    python3 plan.py strike                                # King Soopers and controls
    python3 plan.py panel --tickers COST,WMT,KR --stores 200
    python3 plan.py panel ... --morning                   # placebo: 06:00 passes

Writes cache/<run>/stores.json (outlines) and data/<run>_plan.csv (one row
per store) with the number of passes and prints the expected transfer.
Answers of OpenStreetMap and the catalogue are cached; a second run is quick.
"""

from __future__ import annotations

import argparse
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import panel
from panel import lots, rtc

# Pilot: about 3 GB in 8 minutes for 6,253 windows (3,168 passes in VV, 3,085 in VH).
MB_PER_WINDOW = 3000 / 6253
WINDOWS_PER_SECOND = 6253 / 480
CACHE_KB_PER_WINDOW = 48_000 / 6253


def outlined(stores: list[dict]) -> tuple[list[dict], str]:
    """Outlines by the pilot's rule, in the order given."""
    out, days = [], set()
    for i in range(0, len(stores), lots.CHUNK):
        chunk = stores[i:i + lots.CHUNK]
        answer, day = lots.fetch(chunk)
        days.add(day)
        for s in chunk:
            out.append({**lots.outline(s, answer["elements"]),
                        "ticker": s["ticker"], "group": s.get("group", "panel")})
        print(f"outlines {len(out)}/{len(stores)}", flush=True)
    return out, max(days, default=date.today().isoformat())


def cost(windows: int) -> str:
    return (f"{windows:,} windows, about {windows * MB_PER_WINDOW / 1000:.1f} GB to transfer, "
            f"{windows / WINDOWS_PER_SECOND / 60:.0f} minutes at the pilot's speed, "
            f"{windows * CACHE_KB_PER_WINDOW / 1000:.0f} MB kept in cache/")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("run", choices=["strike", "panel"])
    ap.add_argument("--tickers", default="COST,WMT,KR")
    ap.add_argument("--stores", type=int, default=200, help="per firm, before the lot rule")
    ap.add_argument("--morning", action="store_true")
    ap.add_argument("--from", dest="first", type=date.fromisoformat, default=rtc.FIRST)
    args = ap.parse_args()

    everything = panel.read_stores()
    near = panel.Near(everything)
    if args.run == "strike":
        chosen = panel.strike_stores(everything, near)
        first, last = panel.STRIKE_YEARS
    else:
        clear = panel.alone(
            [s for s in everything if s["ticker"] in args.tickers.split(",")], near)
        chosen = [s for t in args.tickers.split(",") for s in panel.drawn(clear, t, args.stores)]
        first, last = args.first, rtc.LAST
    state = panel.MORNING if args.morning else panel.EVENING
    print(f"{len(chosen)} stores without another candidate firm within 300 m", flush=True)

    stores, retrieved = outlined(chosen)
    entering = [s for s in stores if s["enters"]]

    def passes(store: dict) -> list[tuple[date, int]]:
        cat = panel.catalogue(store, first, last)
        listing = [(day, products[0]["state"], orbit) for (day, orbit), products in cat.items()]
        return panel.wanted(listing, state, first, last, every_orbit=args.run == "strike")

    with ThreadPoolExecutor(max_workers=4) as pool:
        found = list(pool.map(passes, entering))
    name = args.run + ("_morning" if args.morning else "")
    planned = {s["store"]: p for s, p in zip(entering, found)}
    panel.write_json(panel.CACHE / name / "stores.json", {
        "run": args.run, "retrieved_on": retrieved,
        "stores": [{**s, "passes": [[d.isoformat(), o] for d, o in planned[s["store"]]]}
                   for s in entering]})
    panel.DATA.mkdir(exist_ok=True)
    with (panel.DATA / f"{name}_plan.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["ticker", "group", "store", "lat", "lon", "lot_pixels", "roof_pixels",
                    "enters", "orbits", "passes", "outlines_retrieved_on"])
        for s in stores:
            mine = planned.get(s["store"], [])
            w.writerow([s["ticker"], s["group"], s["store"], s["lat"], s["lon"],
                        s["lot_pixels"], s["roof_pixels"], "yes" if s["enters"] else "no",
                        len({o for _, o in mine}), len(mine), retrieved])
    for key in sorted({(s["ticker"], s["group"]) for s in stores}):
        mine = [s for s in stores if (s["ticker"], s["group"]) == key]
        n = [len(planned[s["store"]]) for s in mine if s["enters"]]
        print(f"  {key[0]} ({key[1]}): {len(n)} of {len(mine)} stores enter, {sum(n):,} passes")
    print("to read (VV):", cost(sum(map(len, found))))


if __name__ == "__main__":
    main()
