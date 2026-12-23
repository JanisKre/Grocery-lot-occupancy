"""Which US lots a person has to label so that the detector can be judged on US images (check V1).

    python us_plan.py draw                 # → data/validation-us/plan.csv, plan.json, sites.csv
    python us_plan.py build                # finished tiles of that folder → its dataset/ (split "test")
    python us_plan.py status --app data/validation-us/app-counts.csv    # what is labelled, what is missing

The plan is a list of sites × dates, stratified by source class (orthophoto,
satellite) and resolution band, spread over census regions, segments and chains,
drawn with a fixed seed from locations and image metadata alone. It says how many
sites a stated precision of the count error needs, and where the known images do
not suffice. It downloads nothing and holds no label.

Two routes, because two licences:

* `studio`: public-domain NAIP images. Fetched and labelled with boxes in a blind
  sandbox folder, scored with the app's benchmark and evaluate.py. Gives
  precision and recall as well.
* `app`: images of the Esri archive. They are looked at and counted by hand in the
  app, never fetched here and never used for training; the result is for
  internal use (docs/wayback-archive.md). Gives the count error against fill.

Fill cannot be known before somebody has counted, so it is no stratum of the draw:
`status` reports the fill bands reached, and the reserve sites of a cell are taken
in the order of the plan until every band has enough. That choice looks at the hand
counts only, never at the detector's error.

Plan sites are at least 400 m from every training site (data/sites.csv) and from each
other; select_sites.py and harvest_app.py keep later training sites away from them.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
import re
import shutil
from collections import Counter, defaultdict
from pathlib import Path

import us_report
from common import DATA, ROOT, VALIDATION_US, corrected_labels, reviewed_sites, site_of, tiles_by_site, write_json_atomic, write_obb_labels, write_text_atomic
from fetch_tiles import NAIP_SHARP_STATES
from select_sites import COLUMNS, STORES_CSV, distance_m, position, read_existing, read_stores
from us_report import MIN_SITES, band_of

SEED = 20261221  # the study's seed (research/SPECIFICATION.md, section 3)
MIN_DISTANCE_M = 400
FIRST_DAY, LAST_DAY = "2016-01-01", "2026-09-30"  # images the study can use (section 3, "Period")
RESEARCH = ROOT.parent / "research"
SCENE_FILES = (
    RESEARCH / "imagery_density" / "data" / "scenes.csv",
    RESEARCH / "scene_pairs" / "data" / "pairs_scenes.csv",
    RESEARCH / "validation" / "data" / "king_soopers_scenes.csv",
)
FIRMS_CSV = ROOT.parent / "datasets" / "data" / "firms.csv"

# (source class, resolution band) → route. Bands: us_report.BANDS.
CELLS = {
    ("satellite", "0.20-0.32"): "app",
    ("satellite", "0.32-0.35"): "app",
    ("orthophoto", "up to 0.20"): "app",
    ("orthophoto", "0.20-0.32"): "studio",
}

REGIONS = {
    "northeast": "CT ME MA NH RI VT NJ NY PA",
    "midwest": "IL IN MI OH WI IA KS MN MO NE ND SD",
    "south": "DE DC FL GA MD NC SC VA WV AL KY MS TN AR LA OK TX",
    "west": "AZ CO ID MT NV NM UT WY AK CA HI OR WA",
}
REGION_OF = {state: region for region, states in REGIONS.items() for state in states.split()}

# The rule of `sourceClassOf` in desktop-app/src/shared/image-series.ts.
SATELLITE = {"maxar", "airbus"}
ORTHOPHOTO = {"naip", "aerial-vendor", "survey", "microsoft"}
SURVEY_BODIES = re.compile(
    r"\bvgin\b|^commonwealth of|^new york state\b|\bigio\b|\bsemcog\b|\bsewrpc\b|\bswrpc\b|^se wisc reg planning|\bvcgi\b|\bnc cgia\b|^fdor\b"
    r"|^maine geolibrary|^mo911serviceboard|^stl imagery consortium|^east-west gateway|^dgco & lawrence|^lawrence_ks|^fargo, north dakota|^la crosse co wi"
)

PLAN_COLUMNS = ["source", "band", "route", "role", "order", "site", "osm", "ticker", "segment", "state", "region", "lat", "lon", "captured_at", "resolution_m", "imagery"]


def source_class(row: dict) -> str | None:
    if row["family"] in SATELLITE:
        return "satellite"
    if row["family"] in ORTHOPHOTO or SURVEY_BODIES.search(row["source"].lower()) or re.search(r"ortho(?!rect)", row["collection"].lower()):
        return "orthophoto"
    return None


# --- how many ---------------------------------------------------------------------------


def sites_needed(half_width: float, sd: float, dates: float = 1.0, rho: float = 0.5) -> int:
    """Sites for a 95 % interval of ± `half_width` around the mean relative count error.

    `sd` is the spread of the relative error between images. Images of one site
    err alike (correlation `rho`), so `dates` images of a site are worth
    dates / (1 + (dates − 1) · rho) sites, not `dates`."""
    if half_width <= 0 or sd <= 0 or dates < 1 or not 0 <= rho <= 1:
        raise ValueError("half width and spread must be positive, dates at least 1, rho between 0 and 1")
    effective = dates / (1 + (dates - 1) * rho)
    return max(MIN_SITES, math.ceil((1.959964 * sd / half_width) ** 2 / effective - 1e-9))


# --- candidates --------------------------------------------------------------------------


def segments() -> dict[str, str]:
    with FIRMS_CSV.open(newline="", encoding="utf-8") as f:
        return {r["ticker"]: r["segment"] for r in csv.DictReader(f)}


def scene_candidates(paths, segment_of: dict[str, str]) -> dict[tuple[str, str], list[dict]]:
    """Stores with dated archive images, per cell, from the metadata files of research/."""
    cells: dict[tuple[str, str], dict[str, dict]] = defaultdict(dict)
    for path in paths:
        with open(path, newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                day = r["captured_at"]
                # The first of a month often stands for "that month" (specification, section 4).
                if not re.fullmatch(r"\d{4}-\d\d-\d\d", day) or day.endswith("-01") or not FIRST_DAY <= day <= LAST_DAY or not r["resolution_m"]:
                    continue
                gsd, source = float(r["resolution_m"]), source_class(r)
                cell = (source, band_of(gsd))
                if CELLS.get(cell) != "app":
                    continue
                site = cells[cell].setdefault(
                    r["osm"],
                    {"id": r["osm"], "osm": r["osm"], "ticker": r["ticker"], "segment": segment_of.get(r["ticker"], "unknown"), "state": r["state"],
                     "region": REGION_OF.get(r["state"], "unknown"), "lat": r["lat"], "lon": r["lon"], "scenes": {}},
                )  # fmt: skip
                site["scenes"].setdefault(day, (gsd, r["source"]))
    return {cell: list(sites.values()) for cell, sites in cells.items()}


def store_candidates(path: Path, segment_of: dict[str, str]) -> list[dict]:
    """Stores in states with public-domain images of 0.3 m; one flight each, dated when fetched."""
    out = []
    for r in read_stores(path):
        if r["state"] not in NAIP_SHARP_STATES:
            continue
        kind = {"n": "node", "w": "way", "r": "relation"}[r["id"][3]]
        out.append({**r, "osm": f"{kind}/{r['id'][4:]}", "segment": segment_of.get(r["ticker"], "unknown"), "region": REGION_OF[r["state"]], "scenes": {"": (0.3, "USGS NAIP")}})
    return out


# --- draw --------------------------------------------------------------------------------


class Neighbourhood:
    """Points in cells of about 0.01°, so that a distance check looks at few of them."""

    def __init__(self, rows: list[dict]):
        self.cells: dict[tuple[int, int], list[tuple[float, float]]] = defaultdict(list)
        for r in rows:
            self.add(position(r))

    def add(self, p: tuple[float, float]) -> None:
        self.cells[(math.floor(p[0] * 100), math.floor(p[1] * 100))].append(p)

    def near(self, p: tuple[float, float], metres: float) -> bool:
        a, b = math.floor(p[0] * 100), math.floor(p[1] * 100)
        # 0.01° of longitude is over 400 m up to 68° north.
        return any(distance_m(p, q) < metres for i in (-1, 0, 1) for j in (-1, 0, 1) for q in self.cells.get((a + i, b + j), ()))


def draw_cell(candidates: list[dict], count: int, dates: int, taken: Neighbourhood, rng: random.Random) -> list[dict]:
    """`count` sites, always from the segment, region and chain with the fewest so far.

    Every other site must have several dates while such sites are left: the error of a
    change is only seen where one store is counted twice."""
    # A balanced pick among tens of thousands is no better than among a few hundred per group.
    groups: dict[tuple[str, str, str], list[dict]] = defaultdict(list)
    pool = sorted(candidates, key=lambda c: c["id"])
    rng.shuffle(pool)
    for c in pool:
        groups[(c["segment"], c["region"], c["ticker"])].append(c)
    seen = {"segment": Counter(), "region": Counter(), "ticker": Counter()}
    chosen: list[dict] = []
    several = 0
    while len(chosen) < count and groups:
        want_several = dates > 1 and several < math.ceil((len(chosen) + 1) / 2)
        keys = list(groups)
        if want_several:
            keys = [k for k in keys if any(len(c["scenes"]) >= dates for c in groups[k])] or keys
        key = min(keys, key=lambda k: (seen["segment"][k[0]], seen["region"][k[1]], seen["ticker"][k[2]]))
        group = groups[key]
        index = next((i for i, c in enumerate(group) if want_several and len(c["scenes"]) >= dates), 0)
        site = group.pop(index)
        if not group:
            del groups[key]
        if taken.near(position(site), MIN_DISTANCE_M):
            continue
        taken.add(position(site))
        days = sorted(site["scenes"])
        days = sorted(rng.sample(days, dates)) if len(days) > dates else days
        several += len(days) >= dates > 1
        for name, value in zip(("segment", "region", "ticker"), key):
            seen[name][value] += 1
        chosen.append({**site, "days": days})
    return chosen


def draw(candidates: dict[tuple[str, str], list[dict]], needed: dict[tuple[str, str], int], dates: int, training: list[dict], seed: int = SEED, reserve: float = 0.5) -> list[dict]:
    """The rows of plan.csv: the scarcest cell chooses first."""
    taken = Neighbourhood(training)
    rows = []
    for cell in sorted(CELLS, key=lambda c: (len(candidates.get(c, [])), c)):
        want = needed[cell]
        rng = random.Random(f"{seed} {cell[0]} {cell[1]}")
        for i, s in enumerate(draw_cell(candidates.get(cell, []), want + math.ceil(reserve * want), dates, taken, rng)):
            for day in s["days"]:
                gsd, imagery = s["scenes"][day]
                rows.append(
                    {"source": cell[0], "band": cell[1], "route": CELLS[cell], "role": "main" if i < want else "reserve", "order": i + 1, "site": s["id"], **{k: s[k] for k in ("osm", "ticker", "segment", "state", "region", "lat", "lon")},
                     "captured_at": day, "resolution_m": gsd, "imagery": imagery}
                )  # fmt: skip
    return sorted(rows, key=lambda r: (r["source"], r["band"], r["order"], r["captured_at"]))


def cell_summary(rows: list[dict], needed: dict[tuple[str, str], int], vehicles: float) -> list[dict]:
    out = []
    for cell, route in CELLS.items():
        main = [r for r in rows if (r["source"], r["band"]) == cell and r["role"] == "main"]
        dates = Counter(r["site"] for r in main)
        sites = {r["site"]: r for r in main}
        out.append(
            {"source": cell[0], "band": cell[1], "route": route, "sitesNeeded": needed[cell], "sites": len(sites), "short": max(0, needed[cell] - len(sites)),
             "images": len(main), "sitesWithTwoDates": sum(n > 1 for n in dates.values()), "labelsExpected": round(len(main) * vehicles),
             "segments": dict(sorted(Counter(r["segment"] for r in sites.values()).items())), "regions": dict(sorted(Counter(r["region"] for r in sites.values()).items()))}
        )  # fmt: skip
    return out


def cmd_draw(args) -> None:
    folder = VALIDATION_US
    if (folder / "plan.csv").exists() and not args.replace:
        raise SystemExit(f"{folder / 'plan.csv'} exists: labels may rest on it. Pass --replace to draw it anew")
    segment_of = segments()
    candidates = scene_candidates(args.scenes or SCENE_FILES, segment_of)
    candidates[("orthophoto", "0.20-0.32")] = store_candidates(Path(args.stores), segment_of)
    # Half of the sites choose the threshold, the other half is reported: the precision
    # is that of the reported half.
    half = {cell: sites_needed(args.half_width, args.sd, 1.5 if route == "app" else 1.0, args.rho) for cell, route in CELLS.items()}
    needed = {cell: 2 * n for cell, n in half.items()}
    training = read_existing(DATA / "sites.csv")
    rows = draw(candidates, needed, args.dates, training, args.seed)
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "plan.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=PLAN_COLUMNS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    summary = cell_summary(rows, needed, args.vehicles)
    assumed = {"halfWidth": args.half_width, "sdRelativeError": args.sd, "correlationWithinSite": args.rho, "vehiclesPerImage": args.vehicles}
    write_json_atomic(folder / "plan.json", {"seed": args.seed, "minDistanceM": MIN_DISTANCE_M, "trainingSites": len(training), "assumptions": assumed, "cells": summary})
    # What fetch_tiles.py and the studio read when this folder is their data folder.
    ids = {r["osm"] for r in rows if r["route"] == "studio" and (args.reserve or r["role"] == "main")}
    studio = [c for c in candidates[("orthophoto", "0.20-0.32")] if c["osm"] in ids]
    with (folder / "sites.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore", lineterminator="\n")
        w.writeheader()
        w.writerows(sorted(studio, key=lambda r: (r["state"], r["id"])))
    write_text_atomic(folder / "test_sites.txt", "".join(sorted(f"{r['state']}-{r['id']}\n" for r in studio)))
    write_text_atomic(folder / "BLIND", "validation: no model suggestions may be written into this folder (autolabel.py refuses).\n")

    print(f"plan → {folder / 'plan.csv'} (seed {args.seed}, {len(training)} training sites kept {MIN_DISTANCE_M} m away)")
    print(f"assumed, not measured: relative error varies by {args.sd:.0%} between images; target ± {args.half_width:.0%} on the reported half")
    for c in summary:
        print(f"{c['source']:10} {c['band']:10} m  {c['route']:6} {c['sites']:3} of {c['sitesNeeded']} sites, {c['images']} images, {c['sitesWithTwoDates']} sites twice, about {c['labelsExpected']} vehicles")
        print(f"{'':25}segments {c['segments']}  regions {c['regions']}")
        if c["short"]:
            print(f"{'':25}SHORT of {c['short']} sites: the known images do not give the stated precision")


# --- dataset of the finished tiles ----------------------------------------------------------


def cmd_build(_args) -> None:
    """Finished sites of the validation folder as split "test"; nothing for training."""
    if VALIDATION_US != DATA:
        raise SystemExit(f"run this with TRAINING_DATA_DIR={VALIDATION_US}")
    done, all_sites = reviewed_sites(), tiles_by_site()
    if not done:
        raise SystemExit("no site is finished yet: a person has to label every tile of a site first")
    target = DATA / "dataset"
    shutil.rmtree(target, ignore_errors=True)
    boxes = 0
    for site in sorted(done):
        for img in all_sites[site]:
            labels = [(0, corners) for _, corners in corrected_labels(img)]  # one class, `vehicle`
            boxes += len(labels)
            write_obb_labels(target / "labels" / "test" / f"{img.stem}.txt", labels)
            (target / "images" / "test").mkdir(parents=True, exist_ok=True)
            shutil.copy2(img, target / "images" / "test" / img.name)
    print(f"{len(done)} finished of {len(all_sites)} fetched sites, {boxes} labels → {target}")


# --- status ---------------------------------------------------------------------------------


def cmd_status(args) -> None:
    plan = VALIDATION_US / "plan.csv"
    if not plan.exists():
        raise SystemExit("no plan yet: python us_plan.py draw")
    with plan.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    records = us_report.read_app(Path(args.app)) if args.app else []
    counted = {(r.site, r.captured): r for r in records}
    raw = defaultdict(list)
    for tile in (VALIDATION_US / "raw").glob("*.json"):
        raw[site_of(tile)].append(json.loads(tile.read_text()).get("checked") is True)
    finished = {site for site, tiles in raw.items() if tiles and all(tiles)}
    for cell, route in CELLS.items():
        main = [r for r in rows if (r["source"], r["band"]) == cell and r["role"] == "main"]
        if route == "studio":
            done = [r for r in main if f"{r['state']}-{r['site']}" in finished]
            print(f"{cell[0]:10} {cell[1]:10} m  {len(done)} of {len(main)} sites labelled")
            continue
        every = [r for r in rows if (r["source"], r["band"]) == cell]
        hits = [counted[(r["osm"], r["captured_at"])] for r in every if (r["osm"], r["captured_at"]) in counted]
        print(f"{cell[0]:10} {cell[1]:10} m  {len(hits)} of {len(main)} images counted by hand")
        fills = us_report.fill_bands(hits)
        for label, members in fills.items():
            n = len({r.site for r in members})
            print(f"{'':25}fill {label:9} {n} sites" + (f", {MIN_SITES - n} more needed" if n < MIN_SITES else ""))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("draw", help="draw the plan")
    d.add_argument("--half-width", type=float, default=0.05, help="wanted half width of the 95 %% interval of the relative count error")
    d.add_argument("--sd", type=float, default=0.15, help="assumed spread of the relative error between images (0.058 on the German test sites)")
    d.add_argument("--rho", type=float, default=0.5, help="assumed correlation of the error between two images of one site")
    d.add_argument("--dates", type=int, default=2, help="images per site where the archive has them")
    d.add_argument("--vehicles", type=float, default=100, help="assumed vehicles per image, for the labour estimate only")
    d.add_argument("--seed", type=int, default=SEED)
    d.add_argument("--stores", default=str(STORES_CSV))
    d.add_argument("--scenes", nargs="*", help="image metadata in the layout of research/imagery_density/data/scenes.csv")
    d.add_argument("--reserve", action="store_true", help="also put the reserve sites into sites.csv for fetching")
    d.add_argument("--replace", action="store_true", help="overwrite an existing plan")
    d.set_defaults(run=cmd_draw)
    sub.add_parser("build", help="dataset of the finished tiles").set_defaults(run=cmd_build)
    s = sub.add_parser("status", help="what is labelled so far")
    s.add_argument("--app", help="hand counts copied from the app (CSV)")
    s.set_defaults(run=cmd_status)
    args = ap.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
