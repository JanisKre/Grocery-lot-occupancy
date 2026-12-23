#!/usr/bin/env python3
"""Stores that OpenStreetMap lacks, from All The Places.

    python3 scripts/fill_from_atp.py

Reads data/retail_stores_us_all.csv (OpenStreetMap, left as it is) and the
runs of All The Places (CC0) pinned in data/source_chains.csv, and writes
data/retail_stores_us_atp.csv: the stores of the chains' own locators that
have no counterpart in the OpenStreetMap list. The store list is both files.

A store is added only if

- its chain's locator puts stores where they are: the median distance of
  the chain's matched stores to OpenStreetMap is at most MAX_MEDIAN_M. A
  point 200 m off would lead to the wrong parking lot;
- no OpenStreetMap store of the chain is left for it within FAR_M, one to
  one, and none at all lies within NEAR_M;
- no store of the same brand stands within NEAR_M, none of the same firm
  within SAME_SITE_M and, for a drug store, no other firm's store within
  SAME_SITE_M (the rules of fetch_retail_stores.py).

Counters inside another firm's store and stores without opening hours are
dropped when the runs are read (compare_store_sources.py).

Standard library only; inputs are cached in cache/.
"""

from __future__ import annotations

import statistics
import sys

from compare_store_sources import (
    DATA, SAME_SITE_M, Grid, fetch_chains, load_atp, load_osm, match, metres, of_chain, read_csv,
    write_csv,
)

MAX_MEDIAN_M = 100.0
FAR_M = 1000.0
NEAR_M = 150.0  # the app takes two stores of one brand this near for one
PHARMACY = ("amenity=pharmacy", "shop=chemist")
FIELDS = [
    "ticker", "banner", "name", "kind", "state", "postcode", "lat", "lon",
    "atp_spider", "atp_ref", "retrieved_on",
]
FILL_FIELDS = ["ticker", "chain", "osm", "atp", "median_m", "added", "why_not"]
# All The Places' brand -> the name used in data/banners.csv.
BANNERS = {"Fry's Food Stores": "Fry's Food and Drug", "JayC": "Jay C"}


def median_distance(atp: list[dict], osm: list[dict]) -> float | None:
    """How far the locator's points are from the mapped stores."""
    pairs = match(atp, osm, FAR_M)
    return statistics.median(metres(atp[i], osm[j]) for i, j in pairs.items()) if pairs else None


def without_counterpart(atp: list[dict], osm: list[dict]) -> list[dict]:
    pairs = match(atp, osm, FAR_M)
    grid = Grid(osm)
    return [
        r
        for i, r in enumerate(atp)
        if i not in pairs and not any(True for _ in grid.within(r, NEAR_M))
    ]


def new_sites(rows: list[dict], known: list[dict]) -> list[dict]:
    """Without rows at a site that is taken; earlier rows count as taken."""
    everything = known + rows
    grid = Grid(everything)
    dropped: set[int] = set()
    kept = []
    # Drug stores last: they give way to any other store.
    order = sorted(range(len(rows)), key=lambda i: rows[i]["kind"] in PHARMACY)
    done: set[int] = set()
    for i in order:
        r, me = rows[i], len(known) + i
        taken = False
        for d, j in grid.within(r, NEAR_M):
            if j == me or j in dropped or (j >= len(known) and j not in done):
                continue
            other = everything[j]
            counter = r["kind"] in PHARMACY and other["kind"] not in PHARMACY
            same_brand = other["banner"] == r["banner"]
            if same_brand or (d <= SAME_SITE_M and (other["ticker"] == r["ticker"] or counter)):
                taken = True
                break
        done.add(me)
        if taken:
            dropped.add(me)
        else:
            kept.append(r)
    return kept


def output_row(chain: dict[str, str], r: dict) -> dict:
    banner = BANNERS.get(r["banner"], r["banner"])
    return {
        "ticker": chain["ticker"],
        "chain": chain["chain"],
        "banner": banner,
        "name": banner,
        "kind": r["kind"],
        "state": r["state"] or "",
        "postcode": r["postcode"],
        "lat": f'{r["lat"]:.6f}',
        "lon": f'{r["lon"]:.6f}',
        "atp_spider": r["spider"],
        "atp_ref": r["ref"],
        "retrieved_on": r["retrieved_on"],
    }


def main() -> int:
    chains = read_csv(DATA / "source_chains.csv")
    osm = load_osm()
    fetch_chains(chains)
    report, rows = [], []
    for c in chains:
        atp, unlocated = load_atp(c)
        own = of_chain(c, osm)
        entry = {"ticker": c["ticker"], "chain": c["chain"], "osm": len(own),
                 "atp": len(atp) if atp else "", "median_m": "", "why_not": ""}
        report.append(entry)
        if not atp:
            entry["why_not"] = "no locations" if unlocated else "no spider"
            continue
        distance = median_distance(atp, own)
        entry["median_m"] = "" if distance is None else round(distance)
        if distance is None or distance > MAX_MEDIAN_M:
            entry["why_not"] = "points too far off"
            continue
        rows += [
            {**r, "ticker": c["ticker"], "chain": c["chain"]}
            for r in without_counterpart(atp, own)
        ]
    added = [output_row(r, r) for r in new_sites(rows, osm)]
    added.sort(key=lambda r: (r["ticker"], r["banner"], r["atp_spider"], r["atp_ref"]))
    for entry in report:
        entry["added"] = sum(1 for r in added if r["chain"] == entry["chain"])
    write_csv(DATA / "retail_stores_us_atp.csv", FIELDS, added)
    write_csv(DATA / "store_fill_counts.csv", FILL_FIELDS, report)
    print(f"{len(added)} stores added to {len(osm)}; {len(rows) - len(added)} at a taken site")
    return 0


if __name__ == "__main__":
    sys.exit(main())
