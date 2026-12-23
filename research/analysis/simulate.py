"""Do the estimators do what they claim? Simulated panels with known truth.

Each replication draws an unbalanced panel: firms in three segments, 32
quarters, a fifth of the firm-quarters missing, a change in fill and an
error that both persist within a firm (AR(1)), plus firm and cell effects.
Reported per design: how often the tests reject at 5 %, how often the 90 %
bootstrap interval holds the truth, how often the permutation placebo puts
the estimate in its outer 5 %.

    python3 simulate.py            400 replications per design
    python3 simulate.py --full     2,000, in 4 processes

No real data. Standard library only.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from concurrent.futures import ProcessPoolExecutor

from regress import SEED, Regression, Row, permutation_placebo

QUARTERS = 32
PERSISTENCE = 0.4
# name -> firms, true beta, firm effect
DESIGNS = {
    "null, 25 firms, firm effects": (25, 0.0, True),
    "null, 25 firms": (25, 0.0, False),
    "null, 9 firms (Webb)": (9, 0.0, True),
    "effect 0.15, 25 firms, firm effects": (25, 0.15, True),
}


def panel(
    rng: random.Random, firms: int, beta: float, firm_effect: bool, missing: float = 0.2
) -> list[Row]:
    cells: dict[str, float] = {}
    rows = []
    fresh = math.sqrt(1 - PERSISTENCE**2)
    for f in range(firms):
        level = rng.gauss(0, 1) if firm_effect else 0.0
        u, e = rng.gauss(0, 1), rng.gauss(0, 1)
        for q in range(QUARTERS):
            u = PERSISTENCE * u + fresh * rng.gauss(0, 1)
            e = PERSISTENCE * e + fresh * rng.gauss(0, 1)
            if rng.random() < missing:
                continue
            cell = f"s{f % 3} q{q:02}"
            shock = cells.setdefault(cell, rng.gauss(0, 1))
            x = u + 0.5 * shock
            rows.append(Row(f"F{f:02}", f"q{q:02}", cell, x, beta * x + level + shock + e))
    return rows


def replicate(job: tuple[str, int, int, int]) -> dict[str, int]:
    design, start, stop, draws = job
    firms, beta, firm_effect = DESIGNS[design]
    tally = dict.fromkeys(("runs", "bootstrap", "two_way", "covered", "permutation"), 0)
    for i in range(start, stop):
        reg = Regression(panel(random.Random(f"{SEED} {design} {i}"), firms, beta, firm_effect), firm_effect)
        boot = reg.bootstrap(draws, seed=SEED + i)
        fit = reg.fit(boot)
        tally["runs"] += 1
        tally["bootstrap"] += fit.p_bootstrap <= 0.05
        tally["two_way"] += fit.p_two_way <= 0.05
        # In the 90 % interval exactly if the truth is not rejected at 10 %.
        tally["covered"] += boot.p_value(beta) > 0.10
        tally["permutation"] += permutation_placebo(reg, 199, seed=SEED + i)["p"] <= 0.05
    return tally


def simulate(replications: int, draws: int = 399, workers: int = 4) -> dict[str, dict[str, float]]:
    size = max(1, math.ceil(replications / 10))
    jobs = [
        (design, a, min(a + size, replications), draws)
        for design in DESIGNS
        for a in range(0, replications, size)
    ]
    total: dict[str, dict[str, int]] = {}
    with ProcessPoolExecutor(min(workers, 4)) as pool:
        for job, tally in zip(jobs, pool.map(replicate, jobs)):
            into = total.setdefault(job[0], dict.fromkeys(tally, 0))
            for k, v in tally.items():
                into[k] += v
    return {
        d: {"runs": t["runs"], **{k: t[k] / t["runs"] for k in t if k != "runs"}}
        for d, t in total.items()
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--full", action="store_true", help="2,000 replications per design")
    args = ap.parse_args()
    print(json.dumps(simulate(2000 if args.full else 400), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
