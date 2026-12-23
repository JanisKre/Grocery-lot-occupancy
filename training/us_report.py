"""How well the detector counts on US images, per source class and resolution (check V1).

    python us_report.py --app data/validation-us/app-counts.csv
    python us_report.py --benchmark app-bench.json --tiles evaluate.json --out data/validation-us
    python us_report.py propagate --recall 0.98 --recall-slope 0.15 --before 0.40 --after 0.43

Inputs, all resting on labels a person made (us_plan.py says which):

* `--app`: the hand counts of the app, "Counting accuracy" → "Copy as CSV". Counts on
  the lot, with its capacity, so the error can be set against fill. No boxes: no
  precision and no recall.
* `--benchmark`: JSON of the app's own pipeline over the labelled tiles
  (`npm run benchmark:detection`). Counts per site.
* `--tiles`: JSON of `evaluate.py --split test --sweep` over the same tiles: matches at
  probIoU 0.5, for precision and recall.

Rules:

* The unit is the site. Every interval resamples whole sites with all their images.
* Per source class, half of the sites choose the threshold (lowest mean absolute
  error) and only the other half is reported. With one threshold in the input nothing
  is chosen, and all sites are reported at it.
* Below MIN_SITES sites or MIN_VEHICLES labelled vehicles there is no number, only what
  is missing. The bars are drafts until the owner sets them in the protocol.

Writes us-validation.json and us-validation.md. Standard library only.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import math
import random
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

MIN_SITES = 12  # as VALIDATION_MIN_STORES in desktop-app/src/shared/count-validation.ts
MIN_VEHICLES = 100
MIN_FILL_SPREAD = 0.05  # a slope over lots that are all equally full says nothing
ROUNDS = 2000
SEED = 20261221
TOLERANCE = 0.2

# Native resolution, metres per pixel: (label, above, up to). 1 ft = 0.3048 m is in the middle band.
BANDS = (("up to 0.20", 0.0, 0.20), ("0.20-0.32", 0.20, 0.32), ("0.32-0.35", 0.32, 0.35))
FILL_BANDS = (("under 20%", 0.0, 0.2), ("20-40%", 0.2, 0.4), ("40-60%", 0.4, 0.6), ("over 60%", 0.6, math.inf))
SOURCES = ("orthophoto", "satellite")

# DRAFT, not decided by the owner (specification, section 10, decision 5).
DRAFT_BARS = {"maxAbsBias": 0.10, "minWithin20": 0.80, "minFillSlope": 0.80}


@dataclass(frozen=True)
class Record:
    """One labelled image."""

    site: str
    captured: str
    source: str
    gsd: float
    truth: int
    predicted: dict[float, int]
    capacity: float | None = None
    # threshold → (matched, detected, labelled), from the tile evaluation
    boxes: dict[float, tuple[int, int, int]] = field(default_factory=dict)
    pilot_only: bool = False


def band_of(gsd: float) -> str | None:
    return next((label for label, low, high in BANDS if low < gsd <= high), None)


def fill_bands(records: list[Record]) -> dict[str, list[Record]]:
    out: dict[str, list[Record]] = {label: [] for label, _, _ in FILL_BANDS}
    for r in records:
        if r.capacity:
            fill = r.truth / r.capacity
            out[next(label for label, low, high in FILL_BANDS if low <= fill < high)].append(r)
    return out


# --- input ----------------------------------------------------------------------------------


def app_rows(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    needed = {"store", "captured_at", "source", "resolution_m", "capacity", "hand_count", "detector", "threshold", "pilot_only"}
    if rows and not needed <= set(rows[0]):
        raise SystemExit(f"{path}: columns {', '.join(sorted(needed - set(rows[0])))} are missing. Copy the table again from the app")
    return rows


def read_app(path: Path) -> list[Record]:
    out = []
    for n, r in enumerate(app_rows(path), 2):
        if r["source"] not in SOURCES:
            raise SystemExit(f"{path}:{n}: unknown source class {r['source']!r}")
        if not r["resolution_m"]:
            continue
        out.append(
            Record(
                site=r.get("osm") or r["store"],
                captured=r["captured_at"],
                source=r["source"],
                gsd=float(r["resolution_m"]),
                truth=int(r["hand_count"]),
                predicted={round(float(k[6:]), 4): int(v) for k, v in r.items() if k.startswith("count_") and v != ""},
                capacity=float(r["capacity"]) if r["capacity"] else None,
                pilot_only=r["pilot_only"] == "yes",
            )
        )
    return out


def read_benchmark(benchmark: dict | None, tiles: dict | None, imagery: dict[str, dict], source: str = "orthophoto") -> list[Record]:
    """Labelled tiles, one image per site. Counts come from the app's pipeline where it was
    run; precision and recall always from the tile evaluation. A site whose resolution
    is not known enters nothing."""
    if benchmark is None and tiles is None:
        return []
    counts = benchmark["mosaic"]["perSite"] if benchmark else tiles["perSite"]
    matches = tiles["perSite"] if tiles else {}
    out = []
    for site, row in sorted(counts.items()):
        meta = imagery.get(site)
        if not meta:
            continue
        m = matches.get(site)
        out.append(
            Record(
                site=site,
                captured=meta.get("captured", ""),
                source=source,
                gsd=float(meta["native_gsd_m"]),
                truth=row["expected"],
                predicted={round(float(t), 4): n for t, n in row["predicted"].items()},
                boxes={round(float(t), 4): (n, m["predicted"][t], m["expected"]) for t, n in m["matched"].items()} if m else {},
            )
        )
    return out


# --- figures ----------------------------------------------------------------------------------


def slope(xs: list[float], ys: list[float]) -> float | None:
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx if sxx > 1e-12 else None


def mean_absolute_error(rows: list[Record], t: float) -> float:
    return sum(abs(r.predicted[t] - r.truth) for r in rows) / len(rows)


def relative_bias(rows: list[Record], t: float) -> float | None:
    truth = sum(r.truth for r in rows)
    return sum(r.predicted[t] - r.truth for r in rows) / truth if truth else None


def within(rows: list[Record], t: float) -> float:
    return sum(abs(r.predicted[t] - r.truth) <= TOLERANCE * r.truth for r in rows) / len(rows)


def precision(rows: list[Record], t: float) -> float | None:
    found = sum(r.boxes[t][1] for r in rows)
    return sum(r.boxes[t][0] for r in rows) / found if found else None


def recall(rows: list[Record], t: float) -> float | None:
    labelled = sum(r.boxes[t][2] for r in rows)
    return sum(r.boxes[t][0] for r in rows) / labelled if labelled else None


def fill_slope(rows: list[Record], t: float) -> float | None:
    """Points of measured fill per point of true fill, over all lots."""
    return slope([r.truth / r.capacity for r in rows], [r.predicted[t] / r.capacity for r in rows])


def change_slope(rows: list[Record], t: float) -> float | None:
    """The same within stores: what is left of a true change (each store less its mean)."""
    xs, ys = [], []
    for group in by_site(rows).values():
        fills = [r.truth / r.capacity for r in group]
        found = [r.predicted[t] / r.capacity for r in group]
        xs += [f - sum(fills) / len(fills) for f in fills]
        ys += [f - sum(found) / len(found) for f in found]
    return slope(xs, ys)


def by_site(rows: list[Record]) -> dict[str, list[Record]]:
    out: dict[str, list[Record]] = defaultdict(list)
    for r in rows:
        out[r.site].append(r)
    return dict(out)


def interval(rows: list[Record], figure, rounds: int = ROUNDS, seed: int = SEED) -> list[float] | None:
    """95 % percentile interval over whole sites. A site drawn twice counts as two sites."""
    groups = [group for _, group in sorted(by_site(rows).items())]
    rng = random.Random(seed)
    draws = []
    for _ in range(rounds):
        sample = [
            Record(f"{i}", r.captured, r.source, r.gsd, r.truth, r.predicted, r.capacity, r.boxes, r.pilot_only)
            for i, group in enumerate(rng.choices(groups, k=len(groups)))
            for r in group
        ]
        value = figure(sample)
        if value is not None:
            draws.append(value)
    if len(draws) < 0.95 * rounds:
        return None
    draws.sort()
    return [draws[int(0.025 * len(draws))], draws[math.ceil(0.975 * len(draws)) - 1]]


def refusal(rows: list[Record]) -> str | None:
    sites, vehicles = len(by_site(rows)), sum(r.truth for r in rows)
    if sites < MIN_SITES:
        return f"{sites} of {MIN_SITES} sites"
    if vehicles < MIN_VEHICLES:
        return f"{vehicles} of {MIN_VEHICLES} labelled vehicles"
    return None


def figure_of(rows: list[Record], compute, t: float, rounds: int) -> dict:
    why = refusal(rows)
    value = None if why else compute(rows, t)
    if value is None:
        return {"value": None, "interval": None, "reason": why or "no variation"}
    ends = interval(rows, lambda sample: compute(sample, t), rounds)
    return {"value": round(value, 4), "interval": [round(v, 4) for v in ends] if ends else None, "reason": None}


def describe(rows: list[Record], t: float, rounds: int = ROUNDS) -> dict:
    boxed = [r for r in rows if t in r.boxes]
    sized = [r for r in rows if r.capacity]
    fills = [r.truth / r.capacity for r in sized]
    repeated = [r for group in by_site(sized).values() if len(group) > 1 for r in group]
    # A spread of fill is needed before a slope means anything.
    centre = sum(fills) / len(fills) if fills else 0.0
    spread = math.sqrt(sum((f - centre) ** 2 for f in fills) / len(fills)) if fills else 0.0
    flat = {"value": None, "interval": None, "reason": "the lots are all about equally full"}
    out = {
        "sites": len(by_site(rows)),
        "images": len(rows),
        "vehicles": sum(r.truth for r in rows),
        "countMae": figure_of(rows, mean_absolute_error, t, rounds),
        "relativeBias": figure_of(rows, relative_bias, t, rounds),
        "within20": figure_of(rows, within, t, rounds),
        "precision": figure_of(boxed, precision, t, rounds),
        "recall": figure_of(boxed, recall, t, rounds),
        "fillSlope": flat if not refusal(sized) and spread < MIN_FILL_SPREAD else figure_of(sized, fill_slope, t, rounds),
        "changeSlope": figure_of(repeated, change_slope, t, rounds),
        "biasByFill": {label: {"sites": len(by_site(part)), "images": len(part), **figure_of(part, relative_bias, t, rounds)} for label, part in fill_bands(rows).items()},
    }
    return {**out, "draftVerdict": verdict(out)}


def verdict(figures: dict) -> str:
    """Against the draft bars, by the whole interval: "meets", "misses", or neither yet."""
    checks = []
    for key, inside, outside in (
        ("relativeBias", lambda lo, hi: -DRAFT_BARS["maxAbsBias"] <= lo and hi <= DRAFT_BARS["maxAbsBias"], lambda lo, hi: hi < -DRAFT_BARS["maxAbsBias"] or lo > DRAFT_BARS["maxAbsBias"]),
        ("within20", lambda lo, hi: lo >= DRAFT_BARS["minWithin20"], lambda lo, hi: hi < DRAFT_BARS["minWithin20"]),
        ("fillSlope", lambda lo, hi: lo >= DRAFT_BARS["minFillSlope"], lambda lo, hi: hi < DRAFT_BARS["minFillSlope"]),
    ):
        ends = figures[key]["interval"]
        checks.append("open" if ends is None else "meets" if inside(*ends) else "misses" if outside(*ends) else "open")
    if "misses" in checks:
        return "misses"
    return "meets" if set(checks) == {"meets"} else "undecided"


# --- threshold ----------------------------------------------------------------------------------


def halves(rows: list[Record], seed: int = SEED) -> tuple[set[str], set[str]]:
    """Sites that choose the threshold, and sites that are reported: every other one of each
    resolution band, in an order drawn from the seed and the site's name alone."""
    strata: dict[str | None, list[str]] = defaultdict(list)
    for site, group in by_site(rows).items():
        strata[band_of(min(r.gsd for r in group))].append(site)
    choose: set[str] = set()
    report: set[str] = set()
    for sites in strata.values():
        order = sorted(sites, key=lambda s: hashlib.sha256(f"{seed}|{s}".encode()).hexdigest())
        choose.update(order[1::2])
        report.update(order[0::2])
    return choose, report


def choose_threshold(rows: list[Record], thresholds: list[float]) -> float:
    return min(thresholds, key=lambda t: (round(mean_absolute_error(rows, t), 9), abs(relative_bias(rows, t) or 0.0), t))


def common_thresholds(rows: list[Record]) -> list[float]:
    return sorted(set.intersection(*(set(r.predicted) for r in rows))) if rows else []


def report_source(rows: list[Record], fixed: float | None, rounds: int = ROUNDS) -> dict:
    """One source class: its threshold and the figures of the sites that did not choose it."""
    counted = {"sites": len(by_site(rows)), "images": len(rows)}
    grid = common_thresholds(rows)
    if not rows:
        return {**counted, "status": "refused", "reason": "nothing is labelled"}
    if not grid:
        return {**counted, "status": "refused", "reason": "the images share no threshold"}
    if fixed is not None or len(grid) == 1:
        threshold = min(grid, key=lambda t: abs(t - (fixed if fixed is not None else grid[0])))
        if fixed is not None and abs(threshold - fixed) > 1e-6:
            return {**counted, "status": "refused", "reason": f"no count at the threshold {fixed:g}"}
        basis, shown = "fixed", rows
    else:
        choosing, reporting = halves(rows)
        chosen_on = [r for r in rows if r.site in choosing]
        shown = [r for r in rows if r.site in reporting]
        why = refusal(chosen_on) or refusal(shown)
        if why:
            return {**counted, "status": "refused", "reason": f"{why} in one of the two halves (choosing and reporting)"}
        threshold, basis = choose_threshold(chosen_on, grid), "chosen on the other half"
    if refusal(shown):
        return {**counted, "status": "refused", "reason": refusal(shown)}
    bands = {label: [r for r in shown if band_of(r.gsd) == label] for label, _, _ in BANDS}
    return {
        **counted,
        "status": "reported",
        "threshold": threshold,
        "thresholdBasis": basis,
        "all": describe(shown, threshold, rounds),
        "bands": {label: describe(part, threshold, rounds) if part and not refusal(part) else {"sites": len(by_site(part)), "refused": refusal(part)} for label, part in bands.items()},
    }


def build(records: list[Record], detector: str, fixed: dict[str, float | None] | None = None, rounds: int = ROUNDS) -> dict:
    usable = [r for r in records if band_of(r.gsd)]
    fixed = fixed or {}
    return {
        "check": "V1",
        "detector": detector,
        "seed": SEED,
        "minimum": {"sites": MIN_SITES, "vehicles": MIN_VEHICLES},
        "draftBars": DRAFT_BARS,
        "barsAreDrafts": True,
        "tooCoarse": len(records) - len(usable),
        "pilotOnlyImages": sum(r.pilot_only for r in usable),
        "sources": {s: report_source([r for r in usable if r.source == s], fixed.get(s), rounds) for s in SOURCES},
    }


# --- text ---------------------------------------------------------------------------------------------


def shown_value(f: dict, percent: bool = True) -> str:
    if f["value"] is None:
        return f"– ({f['reason']})"

    def number(v: float) -> str:
        return f"{100 * v:.1f} %" if percent else f"{v:.2f}"

    ends = f"{number(f['interval'][0])} to {number(f['interval'][1])}" if f["interval"] else "no interval"
    return f"{number(f['value'])} ({ends})"


ROWS = (
    ("Mean absolute error, vehicles", "countMae", False),
    ("Relative bias", "relativeBias", True),
    ("Images within 20 %", "within20", True),
    ("Precision", "precision", True),
    ("Recall", "recall", True),
    ("Measured per true point of fill, across lots", "fillSlope", False),
    ("The same within a store over time", "changeSlope", False),
)


def markdown(report: dict) -> str:
    lines = [
        "# Detector on US images (check V1)",
        "",
        f"Detector: {report['detector']}. Computed {report['date']}. 95 % intervals over sites, seed {report['seed']}.",
        "",
        "**The bars are drafts**, not decided by the owner: "
        f"bias within ±{100 * DRAFT_BARS['maxAbsBias']:.0f} %, {100 * DRAFT_BARS['minWithin20']:.0f} % of images within 20 %, slope of fill at least {DRAFT_BARS['minFillSlope']}.",
    ]
    if report["pilotOnlyImages"]:
        lines += ["", f"**Internal use only, not for publication:** {report['pilotOnlyImages']} images come from the Esri archive (docs/wayback-archive.md)."]
    if report["tooCoarse"]:
        lines += ["", f"{report['tooCoarse']} images coarser than 0.35 m are left out."]
    for source, r in report["sources"].items():
        lines += ["", f"## {source.capitalize()}", ""]
        if r["status"] == "refused":
            lines.append(f"**No figure:** {r['reason']}. Labelled so far: {r['sites']} sites, {r['images']} images.")
            continue
        lines += [f"Threshold {r['threshold']:g} ({r['thresholdBasis']}).", ""]
        parts = {"All": r["all"], **{f"{k} m": v for k, v in r["bands"].items() if "refused" not in v}}
        lines += ["| | " + " | ".join(parts) + " |", "| --- |" + " --- |" * len(parts)]
        lines.append("| Sites, images, vehicles | " + " | ".join(f"{p['sites']}, {p['images']}, {p['vehicles']}" for p in parts.values()) + " |")
        for label, key, percent in ROWS:
            lines.append(f"| {label} | " + " | ".join(shown_value(p[key], percent) for p in parts.values()) + " |")
        for label, _, _ in FILL_BANDS:
            lines.append(f"| Bias at fill {label} | " + " | ".join(shown_value(p["biasByFill"][label]) for p in parts.values()) + " |")
        lines.append("| Draft bars | " + " | ".join(p["draftVerdict"] for p in parts.values()) + " |")
        for label, p in r["bands"].items():
            if "refused" in p:
                lines += ["", f"No figure for {label} m: {p['refused']}."]
    return "\n".join(lines) + "\n"


# --- what a miss rate does to a change in fill ----------------------------------------------------------


def measured_fill(true_fill: float, recall_empty: float, recall_slope: float = 0.0, false_fill: float = 0.0) -> float:
    """Fill the detector reports: recall falls by `recall_slope` per unit of fill (dense
    lots), `false_fill` is what it finds in an empty lot, as a share of capacity."""
    return max(0.0, recall_empty - recall_slope * true_fill) * true_fill + false_fill


def propagate(before: float, after: float, recall_empty: float, recall_slope: float = 0.0, false_fill: float = 0.0, recall_before: float | None = None) -> dict[str, float]:
    """A true and a measured change in fill. `recall_before`: recall on an empty lot in
    the earlier image where that differs, for example at another resolution."""
    then = measured_fill(before, recall_empty if recall_before is None else recall_before, recall_slope, false_fill)
    now = measured_fill(after, recall_empty, recall_slope, false_fill)
    return {"true": after - before, "measured": now - then, "error": (now - then) - (after - before)}


# --- cli ---------------------------------------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["propagate"]:
        ap = argparse.ArgumentParser(prog="us_report.py propagate")
        ap.add_argument("--recall", type=float, required=True, help="recall on a nearly empty lot, now")
        ap.add_argument("--recall-before", type=float, help="the same in the earlier image (default: equal)")
        ap.add_argument("--recall-slope", type=float, default=0.0, help="recall lost from an empty to a full lot")
        ap.add_argument("--false-fill", type=float, default=0.0, help="false detections as a share of capacity")
        ap.add_argument("--before", type=float, required=True)
        ap.add_argument("--after", type=float, required=True)
        a = ap.parse_args(argv[1:])
        out = propagate(a.before, a.after, a.recall, a.recall_slope, a.false_fill, a.recall_before)
        print(f"true change {100 * out['true']:+.2f} points, measured {100 * out['measured']:+.2f}, error {100 * out['error']:+.2f}")
        return 0

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--app", type=Path, help="hand counts copied from the app (CSV)")
    ap.add_argument("--benchmark", type=Path, help="JSON of npm run benchmark:detection over the labelled tiles")
    ap.add_argument("--tiles", type=Path, help="JSON of evaluate.py --split test --sweep over the labelled tiles")
    ap.add_argument("--tile-meta", type=Path, help="tile_meta.csv of the labelled tiles (default: data/validation-us)")
    ap.add_argument("--threshold", type=float, help="report at this threshold, fixed before the labels were looked at, instead of choosing one")
    ap.add_argument("--out", type=Path)
    args = ap.parse_args(argv)
    if not (args.app or args.benchmark or args.tiles):
        ap.error("nothing to report on: pass --app, --benchmark or --tiles")

    from common import VALIDATION_US

    detectors: set[str] = set()
    records: list[Record] = []
    if args.app:
        records += read_app(args.app)
        detectors |= {r["detector"] for r in app_rows(args.app)}
    benchmark = json.loads(args.benchmark.read_text()) if args.benchmark else None
    tiles = json.loads(args.tiles.read_text()) if args.tiles else None
    if benchmark or tiles:
        meta_path = args.tile_meta or VALIDATION_US / "tile_meta.csv"
        if not meta_path.exists():
            raise SystemExit(f"{meta_path} is missing: without it the resolution of the tiles is not known")
        with meta_path.open(newline="", encoding="utf-8") as f:
            imagery = {r["tile"].split("__", 1)[0]: r for r in csv.DictReader(f)}
        records += read_benchmark(benchmark, tiles, imagery)
    if benchmark:
        detectors.add(f"{benchmark['model']} {benchmark['version']}")
    elif tiles:
        detectors.add(f"weights {tiles['weightsSha256']}")
    if len(detectors) > 1:
        raise SystemExit(f"counts of different detectors cannot be mixed: {', '.join(sorted(detectors))}")
    report = {
        "date": dt.datetime.now().isoformat(timespec="seconds"),
        **build(records, next(iter(detectors), "none"), {s: args.threshold for s in SOURCES}),
        "tileWeightsSha256": tiles.get("weightsSha256") if tiles else None,
    }
    out = args.out or VALIDATION_US
    out.mkdir(parents=True, exist_ok=True)
    (out / "us-validation.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    text = markdown(report)
    (out / "us-validation.md").write_text(text, encoding="utf-8")
    print(text)
    return 0 if any(s["status"] == "reported" for s in report["sources"].values()) else 1


if __name__ == "__main__":
    sys.exit(main())
