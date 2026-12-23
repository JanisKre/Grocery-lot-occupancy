"""Primary tests P1 to P4, placebos and the confirmation rule.

../SPECIFICATION.md, section 6. Committed before any outcome is loaded.

    python3 study.py --fill fq.csv --outcomes outcomes.csv --outcomes returns.csv \\
                     --off-lot fq_off_lot.csv --out results.json
    python3 study.py ... --open-held-out results.json --out confirmation.json

The first call reads nothing of the held-out period. The second opens it,
once: it needs the in-sample results of the first call, made from the same
code and the same files.

--firms and --periods replace the bundled lists (invented firms only).
Standard library only.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict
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
    read_outcomes,
    segments_of,
)
from freeze import NotFrozen  # noqa: E402  (panel sets the path)
from regress import DRAWS, SEED, Regression, Row, permutation_placebo
from stats import holm

HERE = Path(__file__).resolve().parent
ALPHA = 0.05
HELD_OUT_LEVEL = 0.90
# test -> (outcome, firm effect)
TESTS = {"P1": ("y1", True), "P2": ("y2", True), "P3": ("y3", False), "P4": ("y4", False)}
MIN_P1_PER_CELL = 3
FEASIBLE = {"source": (300, 20), "P1": (100, 8), "grocery": (100, 8)}


def build_rows(
    x: dict[Key, float],
    y: dict[Key, float],
    quarter: dict[Key, str],
    segment: dict[str, str],
    held_out: bool,
    thin_cells: bool,
) -> list[Row]:
    """`thin_cells`: a segment with fewer than three firms in a quarter
    shares the calendar quarter's effect (P1)."""
    keys = sorted(
        k for k in x
        if k in y and k in quarter and k[0] in segment and is_held_out(k[1]) == held_out
    )
    members: dict[tuple[str, str], set[str]] = {}
    for k in keys:
        members.setdefault((segment[k[0]], quarter[k]), set()).add(k[0])
    rows = []
    for k in keys:
        s, q = segment[k[0]], quarter[k]
        alone = thin_cells and len(members[(s, q)]) < MIN_P1_PER_CELL
        rows.append(Row(k[0], q, q if alone else f"{s} {q}", x[k], y[k]))
    return rows


def estimate(rows: list[Row], firm_effect: bool, level: float, draws: int = DRAWS) -> dict:
    try:
        reg = Regression(rows, firm_effect)
    except ValueError as error:
        return {"status": "no estimate", "reason": str(error), "n": len(rows)}
    boot = reg.bootstrap(draws)
    low, high = boot.interval(level)
    return {
        "status": "estimated",
        **asdict(reg.fit(boot)),
        "level": level,
        "low": low,
        "high": high,
    }


def _permute(args: tuple[list[Row], bool, int]) -> dict:
    rows, firm_effect, draws = args
    try:
        return permutation_placebo(Regression(rows, firm_effect), draws)
    except ValueError as error:
        return {"status": "no estimate", "reason": str(error)}


def _estimate(args: tuple[list[Row], bool, float, int]) -> dict:
    return estimate(*args)


def feasibility(fill_keys, y1_keys, firms: dict[str, dict[str, str]]) -> dict:
    """Counts firm-quarters with 30 pairs; needs no outcome value."""
    keys = set(fill_keys)
    groups = {
        "source": keys,
        "P1": keys & set(y1_keys),
        "grocery": {k for k in keys if firms.get(k[0], {}).get("grocery") == "yes"},
    }
    out = {}
    for name, group in groups.items():
        need_n, need_firms = FEASIBLE[name]
        n, g = len(group), len({t for t, _ in group})
        out[name] = {
            "firm_quarters": n, "needed": need_n, "firms": g, "firms_needed": need_firms,
            "feasible": n >= need_n and g >= need_firms,
        }
    return out


def confirm(in_sample: dict, held_out: dict) -> dict:
    """In-sample rejection after Holm and a held-out estimate of the same sign
    whose 90 % interval excludes zero.

    The hypotheses are beta > 0: a link that rejects with a negative sign is
    not confirmed but named as "opposite sign".
    """
    if in_sample.get("status") != "estimated" or not in_sample.get("rejects"):
        return {"confirmed": False, "reason": "no in-sample rejection"}
    if held_out.get("status") != "estimated":
        return {"confirmed": False, "reason": "no held-out estimate"}
    if in_sample["beta"] * held_out["beta"] <= 0:
        return {"confirmed": False, "reason": "signs differ"}
    if held_out["low"] <= 0 <= held_out["high"]:
        return {"confirmed": False, "reason": "held-out interval includes zero"}
    if in_sample["beta"] < 0:
        return {"confirmed": False, "reason": "opposite sign to the hypothesis"}
    return {"confirmed": True, "reason": None}


def run(
    fill: dict[Key, Delta],
    outcomes: dict[str, dict[Key, float]],
    quarter: dict[Key, str],
    firms: dict[str, dict[str, str]],
    off_lot: dict[Key, Delta] | None = None,
    in_sample: dict | None = None,
    draws: int = DRAWS,
    workers: int = 4,
) -> dict:
    """In-sample results; with `in_sample` given, the held-out ones."""
    held_out = in_sample is not None
    segment = segments_of([t for t, _ in fill], firms)
    x = {k: d.value for k, d in fill.items()}
    inside = [k for k in fill if not is_held_out(k[1])]
    # The gate is the in-sample one, also when the held-out period is opened.
    gate = in_sample["feasibility"] if held_out else feasibility(inside, outcomes["y1"], firms)
    if not gate["source"]["feasible"]:
        return {"feasibility": gate, "tests": {}, "status": "not feasible"}
    names = [t for t in TESTS if t != "P1" or gate["P1"]["feasible"]]
    level = HELD_OUT_LEVEL if held_out else 1 - ALPHA

    def rows_for(test: str, regressor: dict[Key, float], outcome: str) -> list[Row]:
        return build_rows(regressor, outcomes[outcome], quarter, segment, held_out, test == "P1")

    jobs = {(t, "main"): (rows_for(t, x, TESTS[t][0]), TESTS[t][1], level, draws) for t in names}
    permutations = {}
    if not held_out:
        if off_lot is not None:
            z = {k: d.value for k, d in off_lot.items()}
            for t in names:
                jobs[(t, "off_lot")] = (rows_for(t, z, TESTS[t][0]), TESTS[t][1], level, draws)
        if outcomes.get("y4_placebo"):
            jobs[("P4", "shifted")] = (rows_for("P4", x, "y4_placebo"), False, level, draws)
        permutations = {t: (jobs[(t, "main")][0], TESTS[t][1], draws) for t in names}
    if workers > 1:
        with ProcessPoolExecutor(min(workers, 4)) as pool:
            done = dict(zip(jobs, pool.map(_estimate, jobs.values())))
            permuted = dict(zip(permutations, pool.map(_permute, permutations.values())))
    else:
        done = {k: _estimate(v) for k, v in jobs.items()}
        permuted = {k: _permute(v) for k, v in permutations.items()}

    tests = {t: done[(t, "main")] for t in names}
    out: dict = {"feasibility": gate, "status": "run", "tests": tests}
    if "P1" not in names:
        out["not_run"] = {"P1": "not feasible"}
    if held_out:
        out["confirmation"] = {
            t: confirm(in_sample["tests"].get(t, {}), tests[t]) for t in names
        }
        return out
    # Holm covers the feasible tests; one without an estimate counts as p = 1.
    adjusted = holm({t: r.get("p_bootstrap", 1.0) for t, r in tests.items()})
    for t, r in tests.items():
        r["p_holm"] = adjusted[t]
        r["rejects"] = r["status"] == "estimated" and adjusted[t] <= ALPHA
    out["placebos"] = {
        "off_lot": {t: r for (t, kind), r in done.items() if kind == "off_lot"} or "no off-lot file",
        "other_firm": permuted,
        "shifted_announcement": done.get(("P4", "shifted"), "no shifted returns"),
    }
    return out


# ------------------------------------------------------------------------- cli


def digest(paths: list[Path]) -> str:
    h = hashlib.sha256()
    for p in paths:
        h.update(hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()


def finite(value):
    """JSON has no infinity: an open end of an interval is null."""
    if isinstance(value, dict):
        return {k: finite(v) for k, v in value.items()}
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def show(result: dict) -> None:
    for name, g in result["feasibility"].items():
        print(
            f"{name:8} {g['firm_quarters']} of {g['needed']} firm-quarters, "
            f"{g['firms']} of {g['firms_needed']} firms: "
            f"{'feasible' if g['feasible'] else 'not feasible'}"
        )
    for t, r in result["tests"].items():
        if r["status"] != "estimated":
            print(f"{t}  no estimate: {r['reason']}")
            continue
        holm_part = f", Holm {r['p_holm']:.4f}" if "p_holm" in r else ""
        print(
            f"{t}  beta {r['beta']:+.4f} [{r['low']:+.4f}, {r['high']:+.4f}] "
            f"({r['level']:.0%}), se {r['se_two_way']:.4f}, bootstrap p "
            f"{r['p_bootstrap']:.4f}{holm_part}, n {r['n']}, {r['firms']} firms"
        )
    for t, c in result.get("confirmation", {}).items():
        print(f"{t}  {'confirmed' if c['confirmed'] else 'not confirmed: ' + c['reason']}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--fill", type=Path, required=True)
    ap.add_argument("--measure", choices=["fill", "day", "scene"], default="fill")
    ap.add_argument("--outcomes", type=Path, action="append", required=True)
    ap.add_argument("--off-lot", type=Path)
    ap.add_argument("--firms", type=Path)
    ap.add_argument("--periods", type=Path, default=PERIODS)
    ap.add_argument("--open-held-out", type=Path, metavar="IN_SAMPLE_RESULTS")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    if args.out.exists():
        ap.error(f"{args.out} exists; results are not overwritten")

    inputs = [args.fill, *args.outcomes, *([args.off_lot] if args.off_lot else [])]
    code = digest(sorted(HERE.glob("*.py")))
    data = digest(inputs)
    before = None
    if args.open_held_out:
        before = json.loads(args.open_held_out.read_text(encoding="utf-8"))
        if before["code"] != code or before["data"] != data:
            ap.error("the in-sample results come from other code or other files")
        if before["status"] != "run":
            ap.error("there is no in-sample result; the held-out period stays closed")

    real = read_firms()
    firms = {**(read_firms(args.firms) if args.firms else {}), **real}
    try:
        outcomes = read_outcomes(args.outcomes, held_out=before is not None, firms=real)
    except NotFrozen as error:
        ap.error(str(error))
    fill = read_fill(args.fill, args.measure)
    calendar = FiscalCalendar.read(args.periods)
    result = run(
        fill,
        outcomes.values,
        calendar_quarters(calendar, fill),
        firms,
        read_fill(args.off_lot, "off_lot") if args.off_lot else None,
        before,
    )
    result = {
        "sample": "held-out" if before else "in-sample",
        "measure": args.measure,
        "code": code,
        "data": data,
        "seed": SEED,
        "draws": DRAWS,
        "held_out_rows_not_read": outcomes.held_out_withheld,
        **result,
    }
    args.out.write_text(json.dumps(finite(result), indent=2) + "\n", encoding="utf-8")
    show(result)
    if outcomes.held_out_withheld:
        print(f"{outcomes.held_out_withheld} held-out outcomes were not read")
    return 0


if __name__ == "__main__":
    sys.exit(main())
