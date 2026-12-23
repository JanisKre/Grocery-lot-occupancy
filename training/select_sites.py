"""Pick a diverse set of retail stores for labelling from the store lists in datasets/data/.

    python select_sites.py --count 80                                    # from retail_stores_us_all.csv
    python select_sites.py ../datasets/data/grocery_stores_us_500.csv    # Walmart, Kroger, Costco only
    python select_sites.py --extend --count 120 --test-share 0.5

* reads both layouts of datasets/data/ (the study's store list and the sample lists)
* keeps only states with imagery sharp enough to count cars (fetch_tiles.imagery_states);
  stores without a state in OSM are left out
* spreads the picks over the states in turn and, within a state, over the chains
  (the chain with the fewest picks so far comes next), reproducible via --seed
* drops stores within --min-distance of an already chosen one: their tiles would
  overlap and leak between the train and validation split

Writes data/sites.csv (`id,lat,lon,state,radius_m,ticker,chain,name`), which stays
git-ignored. The point of a store is its building, the cars stand around it: large
stores get RADIUS_LARGE_M, drug and dollar stores RADIUS_SMALL_M.

With --extend the sites already in data/sites.csv stay as they are (their tiles
and labels keep their names) and --count new sites are appended, each at least
--min-distance from every existing one. The new ids are also written to
data/sites-added-<date>.txt: sites no model has seen yet, for a clean test.
--test-share puts that share of the new sites (per state, at least one per
state) into data/test_sites.txt: make_dataset.py keeps them out of train and
val for good, so they stay unseen.
"""

from __future__ import annotations

import argparse
import csv
import math
import random
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

from common import DATA, ROOT, TEST_SITES, VALIDATION_US
from fetch_tiles import imagery_states

STORES_CSV = ROOT.parent / "datasets" / "data" / "retail_stores_us_all.csv"
COLUMNS = ["id", "lat", "lon", "state", "radius_m", "ticker", "chain", "name"]
RADIUS_LARGE_M = 160
RADIUS_SMALL_M = 80
SMALL_LOT_KINDS = {"shop=variety_store", "shop=chemist", "amenity=pharmacy"}
# The columns read from a store list → our names; the first layout whose columns are all there is used.
LAYOUTS = (
    {"ticker": "ticker", "banner": "chain", "name": "name", "state": "state", "lat": "lat", "lon": "lon", "osm_type": "osm_type", "osm_id": "osm_id", "kind": "kind"},
    {"Ticker": "ticker", "Chain": "chain", "Name": "name", "State": "state", "Latitude": "lat", "Longitude": "lon", "OSM Type": "osm_type", "OSM ID": "osm_id"},
)


def layout_of(columns) -> dict[str, str] | None:
    return next((lay for lay in LAYOUTS if set(lay) <= set(columns or ())), None)


def read_stores(path: Path) -> list[dict]:
    """A store list as rows of `id, lat, lon, state, radius_m, ticker, chain, name`."""
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        layout = layout_of(reader.fieldnames)
        if layout is None:
            raise SystemExit(f"{path} is not a store list: expected the columns {', '.join(LAYOUTS[0])} (or those of the samples in datasets/data/)")
        rows = [{ours: (r[theirs] or "").strip() for theirs, ours in layout.items()} for r in reader]
    for r in rows:
        r["id"] = f"osm{r['osm_type'][:1]}{r['osm_id']}"  # OSM numbers nodes and ways separately
        r["radius_m"] = RADIUS_SMALL_M if r.get("kind") in SMALL_LOT_KINDS else RADIUS_LARGE_M
    return rows


def pick_test(sites: list[str], share: float, seed: int) -> list[str]:
    """`share` of the sites of every state (rounded, at least one), drawn with `seed`."""
    by_state: dict[str, list[str]] = defaultdict(list)
    for s in sorted(sites):
        by_state[s.split("-", 1)[0]].append(s)
    rng = random.Random(seed)
    picked = []
    for state in sorted(by_state):
        group = by_state[state]
        rng.shuffle(group)
        picked += group[: max(1, round(share * len(group)))]
    return sorted(picked)


def read_existing(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def validation_sites() -> list[dict]:
    """Sites of the US validation plan (us_plan.py): no training site may lie next to one."""
    return read_existing(VALIDATION_US / "plan.csv")


def distance_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat = math.radians((a[0] + b[0]) / 2)
    dy = (a[0] - b[0]) * 111_320
    dx = (a[1] - b[1]) * 111_320 * math.cos(lat)
    return math.hypot(dx, dy)


def position(row: dict) -> tuple[float, float]:
    return float(row["lat"]), float(row["lon"])


def choose(stores: list[dict], existing: list[dict], count: int, min_distance: float, seed: int, avoid: list[dict] | None = None) -> tuple[list[dict], int]:
    """`count` stores, states in turn, the least-picked chain of a state first; also how
    many candidates were too close to a chosen or existing site, or to one of `avoid`."""
    rng = random.Random(seed)
    pool: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for r in sorted(stores, key=lambda r: r["id"]):
        pool[r["state"]][r["ticker"]].append(r)
    for chains in pool.values():
        for group in chains.values():
            rng.shuffle(group)
    picks = Counter(r.get("ticker") for r in existing)
    order = {t: rng.random() for t in sorted({r["ticker"] for r in stores})}  # breaks ties between chains
    near = [position(r) for r in [*existing, *(avoid or [])]]
    chosen: list[dict] = []
    too_close = 0
    while len(chosen) < count and pool:
        for state in sorted(pool):
            if len(chosen) >= count:
                break
            chains = pool[state]
            while chains:
                ticker = min(chains, key=lambda t: (picks[t], order[t]))
                r = chains[ticker].pop()
                if not chains[ticker]:
                    del chains[ticker]
                if any(distance_m(position(r), p) < min_distance for p in near):
                    too_close += 1
                    continue
                chosen.append(r)
                near.append(position(r))
                picks[ticker] += 1
                break
            if not chains:
                del pool[state]
    return chosen, too_close


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("stores_csv", nargs="?", default=str(STORES_CSV))
    ap.add_argument("--count", type=int, default=80)
    ap.add_argument("--min-distance", type=float, default=400, help="metres between chosen sites")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--extend", action="store_true", help="keep data/sites.csv and append --count new sites")
    ap.add_argument("--test-share", type=float, default=0.0, help="with --extend: share of the new sites held out as test sites")
    ap.add_argument("--replace", action="store_true", help="overwrite an existing data/sites.csv (its tiles and labels lose their site list)")
    args = ap.parse_args()

    out = DATA / "sites.csv"
    if out.exists() and not args.extend and not args.replace:
        # A new list would forget the old sites: --extend could then place new sites next
        # to (or on) train, val or test sites, and their tiles would leak between splits.
        raise SystemExit(f"{out} exists — pass --extend to add sites (keeps the old ones), or --replace to start over")
    existing = read_existing(out) if args.extend else []
    taken = {r["id"] for r in existing}
    states = imagery_states()

    dropped: Counter[str] = Counter()
    candidates = []
    for r in read_stores(Path(args.stores_csv)):
        if r["id"] in taken:
            dropped["already in the site list"] += 1
        elif not r["state"]:
            dropped["no state in OSM"] += 1
        elif r["state"] not in states:
            dropped["state without imagery of 0.35 m or better"] += 1
        else:
            candidates.append(r)
    chosen, dropped[f"within {args.min_distance:.0f} m of a chosen site"] = choose(candidates, existing, args.count, args.min_distance, args.seed, validation_sites())

    out.parent.mkdir(parents=True, exist_ok=True)
    added = sorted(chosen, key=lambda r: (r["state"], r["id"]))
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore")
        w.writeheader()
        w.writerows(existing + added)
    if args.extend:
        names = [f"{a['state']}-{a['id']}" for a in added]
        added_file = DATA / f"sites-added-{date.today().isoformat()}.txt"
        added_file.write_text("".join(f"{n}\n" for n in names))
        print(f"kept {len(existing)} sites, {len(added)} new ones also listed in {added_file}")
        if args.test_share > 0:
            test = pick_test(names, args.test_share, args.seed)
            old = TEST_SITES.read_text().split() if TEST_SITES.exists() else []
            TEST_SITES.write_text("".join(f"{t}\n" for t in sorted(set(old) | set(test))))
            print(f"{len(test)} of them held out as test sites → {TEST_SITES}")

    print(f"{len(chosen)} sites → {out}")
    for label, key in (("state", "state"), ("chain", "ticker")):
        print(f"per {label}:", ", ".join(f"{k} {v}" for k, v in sorted(Counter(r[key] for r in chosen).items())))
    for reason, n in dropped.items():
        print(f"dropped {n:5}: {reason}")


if __name__ == "__main__":
    main()
