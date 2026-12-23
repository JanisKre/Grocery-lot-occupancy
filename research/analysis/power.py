"""Feasibility and smallest detectable effect, before fill meets outcome.

../SPECIFICATION.md, section 6, "Power and the decision to run". It reads
the output of ../measurement/fill.py and, as plain numbers, how much the
outcomes scatter (`--sd y1=1.8`); it never reads an outcome file.

    python3 power.py --fill firm_quarters.csv --sd y2=2.5 --sd y4=6 [--design-effect 1.5]

With the residual standard deviation s of the outcome within its effects and
x~ the change in fill less the same effects,

    se(beta) = s * sqrt(design effect / sum of x~ squared)
    MDE      = (t(1 - a/2) + t(0.80)) * se(beta),  firms - 1 df

per point of measured fill. The sampling error of the change in fill pulls
an estimate towards zero by the reliability
1 - (sampling variance / variance of x~); an effect per point of true fill
has to be larger than the MDE by that factor. `se` is taken as independent
between firms; what all stores of a scene share is not in it.

`a` is given at 5 % and at 5 % / 4, the first step of Holm's correction.
Standard library only.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from pathlib import Path

from panel import (
    PERIODS,
    Delta,
    FiscalCalendar,
    Key,
    calendar_quarters,
    is_held_out,
    read_fill,
    read_firms,
    segments_of,
)
from regress import Regression
from stats import t_quantile
from study import TESTS, build_rows, feasibility

POWER = 0.80


def detectable(
    fill: dict[Key, Delta],
    quarter: dict[Key, str],
    segment: dict[str, str],
    test: str,
    sd: float,
    design_effect: float = 1.0,
    held_out: bool = False,
    only: set[str] | None = None,
) -> dict:
    x = {k: d.value for k, d in fill.items() if only is None or k[0] in only}
    rows = build_rows(x, dict.fromkeys(x, 0.0), quarter, segment, held_out, test == "P1")
    try:
        reg = Regression(rows, TESTS[test][1])
    except ValueError as error:
        return {"status": "no estimate", "reason": str(error)}
    firms, free = len(reg.slices), reg.n - reg.absorber.rank
    if free < 1:
        return {"status": "no estimate", "reason": "no degrees of freedom left"}
    kept = {(r.firm, r.quarter) for r in reg.rows}
    noise = [d.se**2 for k, d in fill.items() if (k[0], quarter.get(k)) in kept
             and is_held_out(k[1]) == held_out]
    spread = reg.sxx / free
    reliability = max(0.0, 1 - sum(noise) / len(noise) / spread)
    se = sd * math.sqrt(design_effect / reg.sxx)
    out = {
        "status": "ok", "firm_quarters": reg.n, "firms": firms,
        "sd_of_change_within_effects": math.sqrt(spread),
        "reliability": reliability, "se": se,
    }
    for name, alpha in (("mde", 0.05), ("mde_holm_first_step", 0.05 / 4)):
        value = (t_quantile(1 - alpha / 2, firms - 1) + t_quantile(POWER, firms - 1)) * se
        out[name] = value
        out[f"{name}_per_true_point"] = value / reliability if reliability > 0 else math.inf
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--fill", type=Path, required=True)
    ap.add_argument("--measure", choices=["fill", "day", "scene"], default="fill")
    ap.add_argument("--sd", action="append", default=[], metavar="y1=1.8",
                    help="residual standard deviation of the outcome within its effects")
    ap.add_argument("--design-effect", type=float, default=1.0,
                    help="variance inflation from errors correlated within a firm")
    ap.add_argument("--firms", type=Path)
    ap.add_argument("--periods", type=Path, default=PERIODS)
    ap.add_argument("--disclosure", type=Path, default=PERIODS.parent.parent / "disclosure.csv")
    args = ap.parse_args()

    sds = {k: float(v) for k, v in (s.split("=", 1) for s in args.sd)}
    if unknown := set(sds) - {y for y, _ in TESTS.values()}:
        ap.error(f"unknown outcome {sorted(unknown)}")
    if any(v <= 0 for v in sds.values()):
        ap.error("a standard deviation must be positive")
    with args.disclosure.open(encoding="utf-8", newline="") as f:
        reports_y1 = {r["ticker"] for r in csv.DictReader(f)
                      if r["states_transaction_growth"] == "yes"}
    firms = {**(read_firms(args.firms) if args.firms else {}), **read_firms()}
    fill = read_fill(args.fill, args.measure)
    quarter = calendar_quarters(FiscalCalendar.read(args.periods), fill)
    segment = segments_of([t for t, _ in fill], firms)
    y1 = {k for k in fill if k[0] in reports_y1}
    result: dict = {}
    for sample, held_out in (("in-sample", False), ("held-out", True)):
        part = [k for k in fill if is_held_out(k[1]) == held_out]
        entry: dict = {}
        if part:
            entry["mean_sampling_error"] = sum(fill[k].se for k in part) / len(part)
        gate = feasibility(part, y1, firms)
        # The thresholds hold in-sample only; held-out just counts.
        entry["firm_quarters"] = gate if not held_out else {
            k: {"firm_quarters": g["firm_quarters"], "firms": g["firms"]} for k, g in gate.items()
        }
        entry["detectable"] = {
            t: detectable(fill, quarter, segment, t, sds[y], args.design_effect, held_out,
                          reports_y1 if t == "P1" else None)
            for t, (y, _) in TESTS.items() if y in sds
        }
        result[sample] = entry
    print(json.dumps(result, indent=2, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
