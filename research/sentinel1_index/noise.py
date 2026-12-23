"""How small a change could the index show? Arithmetic on the pilot's passes.

    python3 noise.py     # reads ../sentinel1_pilot/data/, writes data/noise.json

The pilot read open weekday evenings around holidays at 60-odd Costco
stores. It was not made for this: with a 12-day repeat a store is seldom
read in the same season of two consecutive years. Two samples are used:

  any-year    the passes around one holiday, against the same store, orbit
              and holiday in any other year (mostly three years apart, so
              changes at the store are overstated)
  year-apart  the passes of a calendar quarter against the same quarter one
              year earlier (the right distance, but few stores)

Each comparison is a small ΔS1. The spread of these splits into

  pass      s²  noise of single passes; shrinks with passes and stores
  store     b²  what changes at one store from year to year; shrinks with stores
  date      d²  shared by stores seen on the same day; shrinks with dates
  common    a²  shared by all stores for weeks; does not shrink at all

Variance of a firm-quarter's index with N stores and n passes per side:
2 · (a² + d² · m + (b² + (s² − d²) / n) / N), m being the chance that a pass
of one store and a pass of another fall on the same day. In the pilot's sample
m is large, because it was read around holidays; for the index it follows from
the orbits of the 300 stores in ../sentinel1_density (`same_day_share`).

`common` is an upper bound on the disturbance: a real change in Costco's
customers is in it too, and with one chain the two cannot be told apart.
What all chains share leaves in a comparison between chains. So the results
are given without it (best case) and with it at the upper end of its 95 %
interval (one chain alone, worst case).
"""

from __future__ import annotations

import csv
import json
import math
import random
import statistics
from collections import Counter, defaultdict
from datetime import date
from itertools import combinations
from pathlib import Path

import panel
from index import decibel

PILOT = panel.RESEARCH / "sentinel1_pilot" / "data"
DENSITY = panel.RESEARCH / "sentinel1_density" / "data" / "s1_store_quarters.csv"
PASSES = 7  # median per quarter, ../sentinel1_density
STORES = (100, 200, 400, 600, 1000)
DRAWS = 2000
# Two-sided 5 % test, 80 % power.
DETECTABLE = 1.959964 + 0.841621
# Assumed, not measured: spread of year-over-year traffic between chains, percent.
TRAFFIC_SD = (2.0, 4.0)

SAMPLES = ("any-year", "year-apart")
Days = dict[date, float]  # dB per day
Comparison = tuple[tuple, str, Days, Days]  # (group, store, later, earlier)


def comparisons(signal: str, sample: str, folder: Path = PILOT) -> list[Comparison]:
    """Open weekday evenings of a store and orbit, set against another year."""
    level: dict[tuple[str, str, str], float] = {}
    evenings: set[tuple[str, str, str]] = set()
    with (folder / "backscatter.csv").open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            lot, roof = decibel(r, "lot"), decibel(r, "roof")
            if lot is not None and roof is not None:
                level[(r["store"], r["day"], r["orbit"])] = {
                    "lot_minus_roof": lot - roof, "lot": lot, "roof": roof}[signal]
                if r["state"] == panel.EVENING:
                    evenings.add((r["store"], r["day"], r["orbit"]))
    # (store, orbit, season) → year → days
    out: dict[tuple, dict[int, Days]] = defaultdict(lambda: defaultdict(dict))
    if sample == "year-apart":
        for store, text, orbit in sorted(evenings):
            day = date.fromisoformat(text)
            if day.weekday() < 5 and not panel.left_out(day):
                season = (day.month - 1) // 3 + 1
                out[(store, orbit, season)][day.year][day] = level[(store, text, orbit)]
        return _against(out, lambda gap: gap == 1)
    with (folder / "events.csv").open(encoding="utf-8", newline="") as f:
        for e in csv.DictReader(f):
            if e["kind"] not in ("event", "weekend"):
                continue
            days = {date.fromisoformat(d): level[(e["store"], d, e["orbit"])]
                    for d in e["references"].split(";")
                    if (e["store"], d, e["orbit"]) in level}
            out[(e["store"], e["orbit"], e["holiday"])][int(e["day"][:4])] = days
    return _against(out, lambda gap: True)


def _against(series: dict[tuple, dict[int, Days]], fits) -> list[Comparison]:
    out = []
    for (store, _, season), years in sorted(series.items()):
        usable = sorted(y for y, days in years.items() if len(days) >= 2)
        out += [((season, a, b), store, years[b], years[a])
                for a, b in combinations(usable, 2) if fits(b - a)]
    return out


def pieces(data: list[Comparison]) -> dict[tuple, dict]:
    """Per season and pair of years the sums the components are made of."""
    groups: dict[tuple, list[tuple[str, Days, Days]]] = defaultdict(list)
    for key, store, now, before in data:
        groups[key].append((store, now, before))
    out = {}
    for key, rows in groups.items():
        s = defaultdict(float)
        for _, now, before in rows:
            own = statistics.fmean(now.values()) - statistics.fmean(before.values())
            v = [statistics.variance(x.values()) for x in (now, before)]
            s["n"] += 1
            s["own"] += own**2 - v[0] / len(now) - v[1] / len(before)
            s["pass"] += sum(v) / 2
            s["change"] += own
        for (sa, na, ba), (sb, nb, bb) in combinations(rows, 2):
            if sa == sb:  # the same store in two orbits is no pair of stores
                continue
            s["pairs"] += 1
            s["cross"] += ((statistics.fmean(na.values()) - statistics.fmean(ba.values()))
                           * (statistics.fmean(nb.values()) - statistics.fmean(bb.values())))
            for x, y in ((na, nb), (ba, bb)):
                same = set(x) & set(y)
                s["share"] += len(same) / (len(x) * len(y)) / 2
                mx, my = statistics.fmean(x.values()), statistics.fmean(y.values())
                scale = math.sqrt(len(x) * len(y) / ((len(x) - 1) * (len(y) - 1)))
                for day in same:
                    s["same_days"] += 1
                    s["same_day"] += scale * (x[day] - mx) * (y[day] - my)
        out[key] = dict(s)
    return out


def components(parts: list[dict]) -> dict:
    """Variance components in dB², from the sums of some groups.

    A negative estimate of a variance is set to zero; `raw_common` keeps the
    estimate as it came out.
    """
    t = defaultdict(float)
    for p in parts:
        for k, v in p.items():
            t[k] += v
    per_pass = t["pass"] / t["n"]
    per_date = min(max(t["same_day"] / t["same_days"], 0.0), per_pass) if t["same_days"] else 0.0
    share = t["share"] / t["pairs"]
    raw = t["cross"] / t["pairs"] / 2 - per_date * share
    common = max(raw, 0.0)
    store = max(t["own"] / t["n"] / 2 - common, 0.0)
    return {"pass": per_pass, "store": store, "date": per_date, "common": common,
            "raw_common": raw, "same_day_share": share}


def same_day_share(path: Path = DENSITY, passes: int = PASSES) -> float:
    """Chance that random passes of two stores in a quarter fall on one day.

    A relative orbit is flown on a fixed day of the 12-day cycle, 175 orbits
    in all. Two stores with the same cycle day share all their days, so a
    random pass of one meets a random pass of the other with chance 1/passes.
    """
    seen: dict[str, Counter] = defaultdict(Counter)
    with path.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["orbit_state"] == panel.EVENING:
                seen[r["osm"]][int(r["relative_orbit"])] += int(r["passes"])
    days = Counter((min(o, key=lambda k: (-o[k], k)) - 1) * 12 // 175 for o in seen.values())
    n = sum(days.values())
    return sum(k * (k - 1) for k in days.values()) / (n * (n - 1)) / passes


def index_se(c: dict, stores: int, share: float, passes: int = PASSES,
             common: float = 0.0) -> float:
    shrinking = (c["store"] + (c["pass"] - c["date"]) / passes) / stores
    shared = c["date"] * share + common
    return math.sqrt(2 * (shrinking + shared))


def closed_to_open() -> float:
    """Size of the pilot's closing-day effect, lot less roof, VV, in dB."""
    results = json.loads((PILOT / "results.json").read_text(encoding="utf-8"))
    return abs(results["estimates"]["vv"]["event:lot_minus_roof"]["mean_db"])


def main() -> None:
    full = closed_to_open()
    share = same_day_share()
    out: dict = {"passes_per_side": PASSES, "closed_to_open_db": full,
                 "same_day_share_of_index": share,
                 "note": "percent = share of the closed-to-open difference; response taken as "
                         "linear in dB, which is not verified"}
    print(f"closed against open: {full:.2f} dB, taken as 100 % of the evening's cars; "
          f"two stores share a pass day with chance {100 * share:.1f} %")
    for signal, sample in ((g, s) for g in ("lot_minus_roof", "lot", "roof") for s in SAMPLES):
        data = comparisons(signal, sample)
        parts = pieces(data)
        c = components(list(parts.values()))
        rng = random.Random(panel.SEED)
        keys = sorted(parts)
        chosen = ([parts[k] for k in rng.choices(keys, k=len(keys))] for _ in range(DRAWS))
        draws = sorted(components(p)["raw_common"] for p in chosen
                       if any(x.get("pairs") for x in p))
        interval = [draws[int(0.025 * len(draws))], draws[int(0.975 * len(draws)) - 1]]
        table = []
        for n in STORES:
            row = {"stores": n}
            for name, common in (("best_case", 0.0), ("worst_case", max(interval[1], 0.0))):
                se = index_se(c, n, share, common=common)
                noise = 100 * se / full
                row[name] = {"se_db": se, "se_percent": noise,
                             "detectable_percent": DETECTABLE * noise,
                             "reliability": {f"traffic_sd_{sd:g}": sd**2 / (sd**2 + noise**2)
                                             for sd in TRAFFIC_SD}}
            table.append(row)
        mine = out.setdefault(signal, {})[sample] = {
            "comparisons": len(data), "stores": len({d[1] for d in data}),
            "seasons_and_years": len(parts),
            "components_db2": c, "common_95_db2": interval, "index": table}
        print(f"\n{signal}, {sample}: {len(data)} comparisons at {mine['stores']} stores, "
              f"{len(parts)} seasons and years")
        print("  sd in dB: " + ", ".join(f"{k} {math.sqrt(c[k]):.3f}"
                                         for k in ("pass", "store", "date", "common"))
              + f"; common variance {c['raw_common']:.4f} [{interval[0]:.4f}, {interval[1]:.4f}]"
              + f"; same day {100 * c['same_day_share']:.1f} %")
        for row in table:
            a, b = row["best_case"], row["worst_case"]
            print(f"  {row['stores']:>5} stores: se {a['se_percent']:.1f} %, detectable "
                  f"{a['detectable_percent']:.0f} %, reliability "
                  + " / ".join(f"{v:.2f}" for v in a["reliability"].values())
                  + f"; worst case detectable {b['detectable_percent']:.0f} %")
    panel.write_json(panel.DATA / "noise.json", out)


if __name__ == "__main__":
    main()
