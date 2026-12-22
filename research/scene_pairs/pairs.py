"""How often does a store have another firm's store in the same image?

The scene-adjusted measure (research/SPECIFICATION.md, section 4) needs, for
a store-image, a store of another sample firm in the same scene within
15 km. Two steps:

    python3 pairs.py geometry    # from the store list alone
    python3 pairs.py scenes      # after measuring Wayback metadata at the sample
    python3 pairs.py within FILE # every pair of stores in one scenes file

`geometry` reads datasets/data/retail_stores_us_all.csv, reports per firm
the share of stores with another firm's store within 1, 5 and 15 km, and
writes a sample of pairs (anchor store plus its nearest other-firm store;
anchors taken firm by firm in the order of the SHA-256 hash of the OSM
object, so the sample is fixed).

Between the two steps:
    python3 ../imagery_density/measure_density.py \
        --stores data/pairs_sample_stores.csv \
        --out data/pairs_scenes.csv --status data/pairs_status.csv

`scenes` reports, per pair, how many usable images of the anchor show the
partner store in the same scene (same capture date and vendor family).

`within` does the same for every pair of stores up to 15 km apart in a
scenes file that is already measured, whatever their firm: whether two
points share an image depends on the imagery, not on who trades there.

Standard library only. Metadata only: no tile is downloaded.
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import statistics
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
STORES = HERE.parent.parent / "datasets" / "data" / "retail_stores_us_all.csv"
RADII_KM = (1.0, 5.0, 15.0)
CELL_DEG = 0.2  # grid cell; 15 km is at most 0.135° of latitude
ANCHORS = 60
USABLE_MAX_M = 0.35
WINDOW = (date(2017, 1, 1), date(2026, 9, 30))


def km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0088 * math.asin(math.sqrt(h))


def read(path: Path) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def osm(row: dict) -> str:
    return f'{row["osm_type"]}/{row["osm_id"]}'


def neighbours(stores: list[dict]) -> list[list[tuple[float, int]]]:
    """Per store: (distance, index) of every other firm's store within 15 km."""
    grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    pts = [(float(s["lat"]), float(s["lon"])) for s in stores]
    for i, (lat, lon) in enumerate(pts):
        grid[(int(lat // CELL_DEG), int(lon // CELL_DEG))].append(i)
    out: list[list[tuple[float, int]]] = []
    limit = RADII_KM[-1]
    for i, (lat, lon) in enumerate(pts):
        # A degree of longitude shrinks with latitude: widen the search.
        reach = int(limit / (111.2 * CELL_DEG * max(0.2, math.cos(math.radians(lat))))) + 1
        cy, cx = int(lat // CELL_DEG), int(lon // CELL_DEG)
        found = []
        for dy in (-1, 0, 1):
            for dx in range(-reach, reach + 1):
                for j in grid.get((cy + dy, cx + dx), ()):
                    if stores[j]["ticker"] == stores[i]["ticker"]:
                        continue
                    d = km(lat, lon, *pts[j])
                    if d <= limit:
                        found.append((d, j))
        out.append(sorted(found))
    return out


def geometry() -> None:
    stores = read(STORES)
    near = neighbours(stores)
    per_firm: dict[str, list[int]] = defaultdict(list)
    for i, s in enumerate(stores):
        per_firm[s["ticker"]].append(i)

    rows = []
    for ticker in sorted(per_firm):
        idx = per_firm[ticker]
        row = {"ticker": ticker, "stores": len(idx)}
        for r in RADII_KM:
            row[f"share_within_{r:g}_km"] = round(
                sum(1 for i in idx if near[i] and near[i][0][0] <= r) / len(idx), 3)
        row["median_other_firms_within_15_km"] = statistics.median(
            len({stores[j]["ticker"] for _, j in near[i]}) for i in idx)
        rows.append(row)
    total = {"ticker": "ALL", "stores": len(stores)}
    for r in RADII_KM:
        total[f"share_within_{r:g}_km"] = round(
            sum(1 for n in near if n and n[0][0] <= r) / len(stores), 3)
    total["median_other_firms_within_15_km"] = statistics.median(
        len({stores[j]["ticker"] for _, j in n}) for n in near)
    rows.append(total)
    DATA.mkdir(exist_ok=True)
    with (DATA / "pair_geometry.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    for row in rows:
        print(row)

    # Sample: firms in turn, stores by hash, each with its nearest other-firm store.
    queues = {
        t: sorted((i for i in idx if near[i]),
                  key=lambda i: hashlib.sha256(osm(stores[i]).encode()).hexdigest())
        for t, idx in per_firm.items()
    }
    anchors: list[int] = []
    tickers = sorted(queues)
    k = 0
    while len(anchors) < ANCHORS and any(queues.values()):
        q = queues[tickers[k % len(tickers)]]
        if q:
            anchors.append(q.pop(0))
        k += 1
    pairs = []
    wanted: dict[int, None] = {}
    for a in anchors:
        d, b = near[a][0]
        pairs.append({"anchor": osm(stores[a]), "anchor_ticker": stores[a]["ticker"],
                      "partner": osm(stores[b]), "partner_ticker": stores[b]["ticker"],
                      "km": round(d, 3)})
        wanted[a] = wanted[b] = None
    with (DATA / "pairs_sample.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(pairs[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(pairs)
    fields = ["chain", "ticker", "osm_type", "osm_id", "state", "lat", "lon"]
    with (DATA / "pairs_sample_stores.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        w.writeheader()
        for i in sorted(wanted):
            s = stores[i]
            w.writerow({"chain": s["banner"], "ticker": s["ticker"], "osm_type": s["osm_type"],
                        "osm_id": s["osm_id"], "state": s["state"], "lat": s["lat"],
                        "lon": s["lon"]})
    print(f"{len(pairs)} pairs, {len(wanted)} stores to measure")


def scenes() -> None:
    by_store: dict[str, dict[tuple[str, str], dict]] = defaultdict(dict)
    for r in read(DATA / "pairs_scenes.csv"):
        if not r["captured_at"] or not r["resolution_m"]:
            continue
        day = date.fromisoformat(r["captured_at"])
        if not WINDOW[0] <= day <= WINDOW[1] or float(r["resolution_m"]) > USABLE_MAX_M:
            continue
        by_store[r["osm"]][(r["captured_at"], r["family"])] = r
    pairs = read(DATA / "pairs_sample.csv")
    bands = {"≤ 1 km": (0, 1), "1–5 km": (1, 5), "5–15 km": (5, 15)}
    out: dict = {"pairs": len(pairs), "usable_max_m": USABLE_MAX_M,
                 "window": [d.isoformat() for d in WINDOW], "bands": {}}
    families = Counter()
    for label, (lo, hi) in bands.items():
        mine = [p for p in pairs if lo < float(p["km"]) <= hi or (lo == 0 and float(p["km"]) <= hi)]
        anchor_scenes = shared = with_shared = 0
        shares = []
        for p in mine:
            a, b = by_store.get(p["anchor"], {}), by_store.get(p["partner"], {})
            common = set(a) & set(b)
            anchor_scenes += len(a)
            shared += len(common)
            with_shared += bool(common)
            if a:
                shares.append(len(common) / len(a))
            for key in common:
                families[key[1]] += 1
        out["bands"][label] = {
            "pairs": len(mine),
            "usable_anchor_images": anchor_scenes,
            "shared_with_partner": shared,
            "share_shared": round(shared / anchor_scenes, 3) if anchor_scenes else None,
            "pairs_with_a_shared_image": with_shared,
            "median_share_per_pair": round(statistics.median(shares), 3) if shares else None,
        }
    a_all = sum(b["usable_anchor_images"] for b in out["bands"].values())
    s_all = sum(b["shared_with_partner"] for b in out["bands"].values())
    out["all"] = {"usable_anchor_images": a_all, "shared_with_partner": s_all,
                  "share_shared": round(s_all / a_all, 3) if a_all else None}
    out["shared_by_family"] = dict(families.most_common())
    (DATA / "shared_scenes.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(out, indent=2, ensure_ascii=False))


def usable_scenes(path: Path) -> tuple[dict[str, set], dict[str, tuple[float, float]]]:
    """Per store the usable scenes in the window, and the store's point."""
    by_store: dict[str, set] = defaultdict(set)
    where: dict[str, tuple[float, float]] = {}
    for r in read(path):
        where[r["osm"]] = (float(r["lat"]), float(r["lon"]))
        if not r["captured_at"] or not r["resolution_m"]:
            continue
        day = date.fromisoformat(r["captured_at"])
        if WINDOW[0] <= day <= WINDOW[1] and float(r["resolution_m"]) <= USABLE_MAX_M:
            by_store[r["osm"]].add((r["captured_at"], r["family"]))
    return by_store, where


def within(path: Path) -> None:
    by_store, where = usable_scenes(path)
    bands = {"≤ 1 km": (0.0, 1.0), "1–5 km": (1.0, 5.0), "5–15 km": (5.0, 15.0)}
    tally = {label: {"ordered_pairs": 0, "usable_images": 0, "shared": 0, "shares": []}
             for label in bands}
    stores = sorted(where)
    for a in stores:
        for b in stores:
            if a == b:
                continue
            d = km(*where[a], *where[b])
            for label, (lo, hi) in bands.items():
                if lo < d <= hi or (lo == 0 and d <= hi):
                    mine, theirs = by_store.get(a, set()), by_store.get(b, set())
                    t = tally[label]
                    t["ordered_pairs"] += 1
                    t["usable_images"] += len(mine)
                    t["shared"] += len(mine & theirs)
                    if mine:
                        t["shares"].append(len(mine & theirs) / len(mine))
    out = {"file": path.name, "stores": len(stores), "usable_max_m": USABLE_MAX_M,
           "window": [d.isoformat() for d in WINDOW], "bands": {}}
    for label, t in tally.items():
        out["bands"][label] = {
            "ordered_pairs": t["ordered_pairs"],
            "usable_images": t["usable_images"],
            "shared_with_the_other_store": t["shared"],
            "share_shared": round(t["shared"] / t["usable_images"], 3)
            if t["usable_images"] else None,
            "median_share_per_pair": round(statistics.median(t["shares"]), 3)
            if t["shares"] else None,
        }
    name = f"within_{path.stem}.json"
    (DATA / name).write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(out, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    args = sys.argv[1:]
    if args == ["geometry"]:
        geometry()
    elif args == ["scenes"]:
        scenes()
    elif len(args) == 2 and args[0] == "within":
        within(Path(args[1]))
    else:
        sys.exit(__doc__)
