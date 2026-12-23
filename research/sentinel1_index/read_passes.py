"""Reads lot and roof backscatter of the planned passes. Gigabytes: needs --start.

    python3 read_passes.py strike            # only says what it would transfer
    python3 read_passes.py strike --start    # reads; stop and start again at will
    python3 read_passes.py panel --start --limit 2000

Every window is cached in cache/windows, so a stopped or partly failed run
goes on where it was. Writes data/<run>_backscatter.csv from all passes that
are complete.
"""

from __future__ import annotations

import argparse
import csv
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import hashlib
import json

import panel
from panel import extract
from plan import cost

extract.POLARISATIONS = ("vv",)
FIELDS = ["ticker", "group", "store", "day", "orbit", "state", "platform", "product",
          "lot_pixels", "roof_pixels", "lot_vv", "lot_valid_vv", "roof_vv", "roof_valid_vv"]


def is_cached(store: str, products: list[dict]) -> bool:
    key = hashlib.sha1(f'{products[0]["id"]}|vv|{store}'.encode()).hexdigest()
    return (extract.WINDOWS / key[:2] / f"{key}.bin").exists()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("run", choices=["strike", "panel", "strike_morning", "panel_morning"])
    ap.add_argument("--start", action="store_true", help="transfer the pixels")
    ap.add_argument("--limit", type=int, help="read at most this many missing passes")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    path = panel.CACHE / args.run / "stores.json"
    if not path.exists():
        raise SystemExit("run plan.py first")
    stores = json.loads(path.read_text(encoding="utf-8"))["stores"]
    tasks = []
    for s in stores:
        if not s["passes"]:
            continue
        days = [date.fromisoformat(d) for d, _ in s["passes"]]
        cat = panel.catalogue(s, min(days), max(days))
        tasks += [(s, day, orbit, cat[(day, orbit)])
                  for day, (_, orbit) in zip(days, s["passes"]) if (day, orbit) in cat]
    missing = [t for t in tasks if not is_cached(t[0]["store"], t[3])]
    print(f"{len(tasks):,} passes planned, {len(tasks) - len(missing):,} already here")
    print("still to read:", cost(len(missing)), flush=True)
    if not args.start:
        print("nothing read; add --start to transfer")
        return

    todo = missing if args.limit is None else missing[:args.limit]
    skipped = {id(t) for t in missing[len(todo):]}
    masks = {s["store"]: extract.Masks(s) for s in stores}
    started, failed, rows = time.time(), 0, []

    def run(task):
        store, _, _, products = task
        try:
            return extract.measure(store, masks[store["store"]], products), None
        except Exception as e:  # one unreadable product must not stop the run
            return None, repr(e)

    now = [t for t in tasks if id(t) not in skipped]
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for n, ((store, day, orbit, _), (row, error)) in enumerate(
                zip(now, pool.map(run, now)), 1):
            if row is None:
                failed += 1
                print(f"  failed {store['store']} {day} orbit {orbit}: {error}", flush=True)
            else:
                rows.append({**row, "ticker": store["ticker"], "group": store["group"],
                             "store": store["store"], "day": day.isoformat(), "orbit": orbit})
            if n % 500 == 0 or n == len(now):
                print(f"{n:,}/{len(now):,}, {failed} failed, {time.time() - started:.0f}s",
                      flush=True)
    out = panel.DATA / f"{args.run}_backscatter.csv"
    tmp = out.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n", extrasaction="ignore")
        w.writeheader()
        for r in sorted(rows, key=lambda r: (r["ticker"], r["store"], r["day"], r["orbit"])):
            w.writerow({k: f"{v:.6g}" if isinstance(v, float) else v for k, v in r.items()})
    tmp.replace(out)
    print(f"{out.name}: {len(rows):,} passes; {failed} failed, {len(skipped):,} not read yet"
          + ("" if not (failed or skipped) else ". Run again before using it"))


if __name__ == "__main__":
    main()
