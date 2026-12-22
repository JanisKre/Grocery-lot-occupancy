"""Backscatter of lot and roof for every pass the closing-day check needs.

    python3 extract.py --plan    # events and passes from the catalogue, no pixel
    python3 extract.py           # reads the pixels (cached in cache/windows)

Writes data/events.csv (events with their references) and
data/backscatter.csv (one row per store and pass: mean linear gamma-nought
of the lot and of the roof, VV and VH).
"""

from __future__ import annotations

import argparse
import array
import csv
import hashlib
import json
import math
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import design
import geo
import rtc

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
WINDOWS = HERE / "cache" / "windows"
MIN_VALID = 0.9
POLARISATIONS = ("vv", "vh")


def load_stores() -> list[dict]:
    return [s for s in json.loads((DATA / "lots.json").read_text())["stores"] if s["enters"]]


def catalogue(store: dict) -> dict[design.Pass, list[dict]]:
    """Products per pass (local day, relative orbit), each list sorted by name."""
    out: dict[design.Pass, list[dict]] = {}
    for p in rtc.passes(store["lat"], store["lon"]):
        if p["orbit"] is None or not p["vv"]:
            continue
        out.setdefault((rtc.local_day(p["at"], store["lon"]), p["orbit"]), []).append(p)
    for products in out.values():
        products.sort(key=lambda p: p["id"])
    return out


def plan(store: dict) -> tuple[list[design.Event], dict[design.Pass, list[dict]]]:
    cat = catalogue(store)
    listing = [(day, products[0]["state"], orbit) for (day, orbit), products in cat.items()]
    return design.events(store["store"], listing), cat


class Masks:
    """Lot and roof pixels of a store on the grid of a product."""

    def __init__(self, store: dict):
        self.store = store
        self._cache: dict[tuple[int, float, float], tuple[set, set]] = {}

    def on(self, zone: int, h: dict) -> tuple[list[tuple[int, int]], list[tuple[int, int]]]:
        """(lot, roof) as scene (column, row) lists, sorted."""
        if h["pixel"] != geo.PIXEL_M:
            raise ValueError(f"pixel size {h['pixel']} m")
        gx, gy = h["x0"] % geo.PIXEL_M, h["y0"] % geo.PIXEL_M
        key = (zone, gx, gy)
        if key not in self._cache:
            s = self.store
            buildings = [geo.project(b["rings"], zone) for b in s["buildings"]]
            lot = geo.pixels([geo.project(p["rings"], zone) for p in s["lot"]], gx, gy,
                             excluded=buildings)
            roof = geo.pixels([geo.project(s["roof"]["rings"], zone)], gx, gy)
            self._cache[key] = (lot, roof)
        lot, roof = self._cache[key]
        dc, dr = round((h["x0"] - gx) / geo.PIXEL_M), round((h["y0"] - gy) / geo.PIXEL_M)
        return (sorted((c - dc, r + dr) for c, r in lot),
                sorted((c - dc, r + dr) for c, r in roof))


def window(product: dict, pol: str, store: dict, masks: Masks) -> dict:
    """Pixel window around lot and roof of one product, from the cache or the network."""
    key = hashlib.sha1(f'{product["id"]}|{pol}|{store["store"]}'.encode()).hexdigest()
    path = WINDOWS / key[:2] / f"{key}.bin"
    if path.exists():
        raw = path.read_bytes()
        cut = raw.index(b"\n")
        meta = json.loads(raw[:cut])
        values = array.array("f")
        values.frombytes(raw[cut + 1:])
        meta["values"] = values
        return meta
    h = rtc.header(product[pol])
    lot, roof = masks.on(product["epsg"] - 32600, h)
    cols = [c for c, _ in lot + roof]
    rows = [r for _, r in lot + roof]
    col0, row0 = min(cols), min(rows)
    ncols, nrows = max(cols) - col0 + 1, max(rows) - row0 + 1
    grid = rtc.read_window(product[pol], h, col0, row0, ncols, nrows)
    values = array.array("f")
    for line in grid:
        values.extend(line)
    meta = {"product": product["id"], "pol": pol, "store": store["store"],
            "x0": h["x0"], "y0": h["y0"], "pixel": h["pixel"],
            "col0": col0, "row0": row0, "cols": ncols, "rows": nrows}
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(json.dumps(meta).encode() + b"\n" + values.tobytes())
    tmp.replace(path)
    meta["values"] = values
    return meta


def mean_over(win: dict, cells: list[tuple[int, int]]) -> tuple[float, float]:
    """(mean linear backscatter over the valid pixels, share of valid pixels)."""
    total, n = 0.0, 0
    for c, r in cells:
        v = win["values"][(r - win["row0"]) * win["cols"] + (c - win["col0"])]
        if v > 0 and math.isfinite(v):  # no-data is -32768 or NaN
            total += v
            n += 1
    return (total / n if n else float("nan")), n / len(cells)


def measure(store: dict, masks: Masks, products: list[dict]) -> dict | None:
    """Lot and roof of one pass: the first product (by name) whose lot counts."""
    best = None
    for product in products:
        row = {"product": product["id"], "at": product["at"], "state": product["state"],
               "platform": product["platform"], "epsg": product["epsg"]}
        for pol in POLARISATIONS:
            if not product[pol]:
                continue
            win = window(product, pol, store, masks)
            lot, roof = masks.on(product["epsg"] - 32600,
                                 {"x0": win["x0"], "y0": win["y0"], "pixel": win["pixel"]})
            row["lot_pixels"], row["roof_pixels"] = len(lot), len(roof)
            row[f"lot_{pol}"], row[f"lot_valid_{pol}"] = mean_over(win, lot)
            row[f"roof_{pol}"], row[f"roof_valid_{pol}"] = mean_over(win, roof)
        if best is None:
            best = row
        if row.get("lot_valid_vv", 0) >= MIN_VALID:
            return row
    return best


FIELDS = ["store", "day", "orbit", "state", "platform", "product", "at", "epsg",
          "lot_pixels", "roof_pixels"] + [
    f"{area}_{what}{pol}" for pol in POLARISATIONS for area in ("lot", "roof")
    for what in ("", "valid_")]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--plan", action="store_true", help="catalogue only, read no pixel")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    stores = load_stores()
    with ThreadPoolExecutor(max_workers=4) as pool:
        plans = list(pool.map(plan, stores))
    all_events = [e for evts, _ in plans for e in evts]
    with (DATA / "events.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["kind", "store", "day", "orbit", "holiday", "references"])
        for e in sorted(all_events, key=lambda e: (e.kind, e.store, e.day, e.orbit)):
            w.writerow([e.kind, e.store, e.day.isoformat(), e.orbit, e.holiday,
                        ";".join(d.isoformat() for d, _ in e.references)])
    kinds = Counter(e.kind for e in all_events)
    tasks = [(s, (day, orbit), cat[(day, orbit)])
             for s, (evts, cat) in zip(stores, plans) for day, orbit in sorted(design.needed(evts))]
    print(f"{len(stores)} stores; events {dict(sorted(kinds.items()))}; "
          f"{len(tasks)} store-passes to read", flush=True)
    by_holiday = Counter((e.kind, e.holiday) for e in all_events if e.kind != "pseudo")
    print("  " + ", ".join(f"{k} {h}: {n}" for (k, h), n in sorted(by_holiday.items())))
    if args.plan:
        return

    masks = {s["store"]: Masks(s) for s in stores}
    started = time.time()
    done = failed = 0

    def run(task):
        store, (day, orbit), products = task
        try:
            row = measure(store, masks[store["store"]], products)
        except Exception as e:  # one unreadable product must not stop the run
            return store, day, orbit, None, repr(e)
        return store, day, orbit, row, None

    rows = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for store, day, orbit, row, error in pool.map(run, tasks):
            done += 1
            if row is None:
                failed += 1
                print(f"  failed {store['store']} {day} orbit {orbit}: {error}", flush=True)
            else:
                rows.append({"store": store["store"], "day": day.isoformat(), "orbit": orbit, **row})
            if done % 250 == 0 or done == len(tasks):
                print(f"{done}/{len(tasks)} store-passes, {failed} failed, "
                      f"{time.time() - started:.0f}s", flush=True)
    with (DATA / "backscatter.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for r in sorted(rows, key=lambda r: (r["store"], r["day"], r["orbit"])):
            w.writerow({k: (f"{r[k]:.6g}" if isinstance(r.get(k), float) else r.get(k, ""))
                        for k in FIELDS})
    print(f"done: {len(rows)} store-passes written, {failed} failed")


if __name__ == "__main__":
    main()
