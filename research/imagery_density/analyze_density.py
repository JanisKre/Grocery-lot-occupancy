"""Summarise data/scenes.csv: is the Wayback archive dense enough?

The question is not how many images one store has, but how many images a
chain has per quarter once every store is counted, and how many of them pair
with an image of the same store one year earlier (the same-store, same-season
comparison a fill-rate signal needs).

Sample figures are scaled to the chain's store count in OSM
(data/stores_all.csv). Calendar quarters; the chains' fiscal quarters differ
(Walmart and Kroger end their year around 31 January, Costco around
1 September).

Usage:  python3 analyze_density.py   → prints tables, writes data/summary.json
"""

from __future__ import annotations

import csv
import json
import statistics
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"

WINDOW = (date(2017, 1, 1), date(2026, 9, 30))  # 39 full quarters
# Resolution classes. ≤ 0.25 m is what the detector is trained for; the app's
# degradation benchmark gives −3 % at 0.30 m, −10 % at 0.40 m, −23 % at 0.50 m.
CLASSES = [
    ("aerial ≤0.15 m", 0.15),
    ("sharp ≤0.25 m", 0.25),
    ("coarse ≤0.35 m", 0.35),
    ("satellite ≤0.50 m", 0.50),
    ("coarser", float("inf")),
]
USABLE_MAX_M = 0.35  # images a count could be made on after validation
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def res_class(res: float | None) -> str:
    if res is None:
        return "unknown"
    for name, limit in CLASSES:
        if res <= limit:
            return name
    return "coarser"


def quarter(d: date) -> str:
    return f"{d.year}Q{(d.month - 1) // 3 + 1}"


def quarters_in_window() -> list[str]:
    out = []
    for y in range(WINDOW[0].year, WINDOW[1].year + 1):
        for q in range(1, 5):
            start = date(y, 3 * q - 2, 1)
            if WINDOW[0] <= start <= WINDOW[1]:
                out.append(f"{y}Q{q}")
    return out


def prev_year(q: str) -> str:
    return f"{int(q[:4]) - 1}{q[4:]}"


def pct(n: int, d: int) -> str:
    return f"{100 * n / d:.0f} %" if d else "–"


def main() -> None:
    with (DATA / "stores_all.csv").open(newline="") as f:
        population = Counter(r["chain"] for r in csv.DictReader(f))
    with (DATA / "store_status.csv").open(newline="") as f:
        status = [r for r in csv.DictReader(f)]
    measured = Counter(r["chain"] for r in status if r["ok"] == "1")
    with (DATA / "scenes.csv").open(newline="") as f:
        scenes = list(csv.DictReader(f))

    for s in scenes:
        s["d"] = date.fromisoformat(s["captured_at"]) if s["captured_at"] else None
        s["res"] = float(s["resolution_m"]) if s["resolution_m"] else None
        s["cls"] = res_class(s["res"])
    dated = [s for s in scenes if s["d"]]
    in_window = [s for s in dated if WINDOW[0] <= s["d"] <= WINDOW[1]]
    usable = [s for s in in_window if s["res"] is not None and s["res"] <= USABLE_MAX_M]
    chains = sorted(measured)
    qs = quarters_in_window()
    years = WINDOW[1].year - WINDOW[0].year + 0.75
    summary: dict = {"window": [str(WINDOW[0]), str(WINDOW[1])], "chains": {}}

    print(f"Stores measured: {sum(measured.values())} of {len(status)}; "
          f"scenes: {len(scenes)} ({len(dated)} dated)\n")

    # ---- per store
    print("## Images per store, window 2017-01 to 2026-09")
    print("| Chain | Stores | Median all | Median ≤0.35 m | Median ≤0.25 m | ≤0.35 m per year | Stores with no image ≤0.35 m |")
    print("|---|---|---|---|---|---|---|")
    for c in chains:
        stores = [r["osm"] for r in status if r["chain"] == c and r["ok"] == "1"]
        per_all = Counter(s["osm"] for s in in_window if s["chain"] == c)
        per_use = Counter(s["osm"] for s in usable if s["chain"] == c)
        per_sharp = Counter(
            s["osm"] for s in in_window if s["chain"] == c and s["res"] and s["res"] <= 0.25
        )
        a = [per_all[o] for o in stores]
        u = [per_use[o] for o in stores]
        sh = [per_sharp[o] for o in stores]
        none = sum(1 for x in u if x == 0)
        print(f"| {c} | {len(stores)} | {statistics.median(a):g} | {statistics.median(u):g} "
              f"| {statistics.median(sh):g} | {statistics.mean(u) / years:.2f} | {pct(none, len(stores))} |")
        summary["chains"][c] = {
            "stores_measured": len(stores),
            "stores_in_osm": population[c],
            "median_images_window": statistics.median(a),
            "median_usable_window": statistics.median(u),
            "median_sharp_window": statistics.median(sh),
            "usable_per_store_year": round(statistics.mean(u) / years, 3),
            "share_no_usable": round(none / len(stores), 3),
        }

    # ---- resolution and sources
    print("\n## Resolution classes (scenes in window)")
    cls_count = Counter(s["cls"] for s in in_window)
    for name, _ in CLASSES + [("unknown", 0)]:
        if cls_count[name]:
            print(f"- {name}: {cls_count[name]} ({pct(cls_count[name], len(in_window))})")
    print("\n## Vendor family (scenes in window)")
    for fam, n in Counter(s["family"] for s in in_window).most_common(8):
        print(f"- {fam}: {n} ({pct(n, len(in_window))})")
    summary["resolution_classes"] = dict(cls_count)
    summary["families"] = dict(Counter(s["family"] for s in in_window))

    # ---- quarter panel scaled to the chain
    print("\n## Per chain and calendar quarter, scaled to every store of the chain (≤0.35 m)")
    print("| Chain | Stores (OSM) | Quarters with ≥1 sample image | Images per quarter: median (min–max) | Same-store YoY pairs per quarter: median (min–max) |")
    print("|---|---|---|---|---|")
    for c in chains:
        scale = population[c] / measured[c]
        by_q: dict[str, set[str]] = defaultdict(set)
        n_by_q: Counter = Counter()
        for s in usable:
            if s["chain"] == c:
                q = quarter(s["d"])
                by_q[q].add(s["osm"])
                n_by_q[q] += 1
        imgs = [n_by_q[q] * scale for q in qs]
        # From the second year on: the quarter a year earlier lies in the window.
        pairs = [len(by_q[q] & by_q[prev_year(q)]) * scale for q in qs if prev_year(q) in qs]
        covered = sum(1 for q in qs if n_by_q[q] > 0)
        print(f"| {c} | {population[c]} | {covered}/{len(qs)} | {statistics.median(imgs):.0f} "
              f"({min(imgs):.0f}–{max(imgs):.0f}) | {statistics.median(pairs):.0f} ({min(pairs):.0f}–{max(pairs):.0f}) |")
        summary["chains"][c].update(
            {
                "quarters_covered": covered,
                "quarters": len(qs),
                "images_per_quarter_scaled": {q: round(n_by_q[q] * scale) for q in qs},
                "yoy_pairs_per_quarter_scaled": {
                    q: round(len(by_q[q] & by_q[prev_year(q)]) * scale) for q in qs
                },
            }
        )

    # ---- when images are taken
    print("\n## When (usable scenes in window)")
    months = Counter(s["d"].month for s in usable)
    print("Month: " + ", ".join(f"{m}:{months[m]}" for m in range(1, 13)))
    wd = Counter(s["d"].weekday() for s in usable)
    print("Weekday: " + ", ".join(f"{WEEKDAYS[i]}:{wd[i]}" for i in range(7)))
    first_of_month = sum(1 for s in usable if s["d"].day == 1)
    print(f"Dated on the 1st of a month (possibly nominal): {first_of_month} ({pct(first_of_month, len(usable))})")
    by_year = Counter(s["d"].year for s in usable)
    print("Per year: " + ", ".join(f"{y}:{by_year[y]}" for y in sorted(by_year)))
    acc = [float(s["accuracy_m"]) for s in usable if s["accuracy_m"]]
    if acc:
        print(f"Stated accuracy: median {statistics.median(acc):.1f} m")
    summary["months"] = dict(months)
    summary["weekdays"] = {WEEKDAYS[i]: wd[i] for i in range(7)}
    summary["first_of_month_share"] = round(first_of_month / len(usable), 3) if usable else None
    summary["usable_per_year"] = dict(by_year)

    (DATA / "summary.json").write_text(json.dumps(summary, indent=2, default=str))
    print("\nwrote data/summary.json")


if __name__ == "__main__":
    main()
