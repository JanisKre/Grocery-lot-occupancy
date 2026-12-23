"""Y3: standardised unexpected revenue per firm and fiscal quarter.

../SPECIFICATION.md, section 5. With revenue per week w (quarters have 12
to 17 weeks) and its change on the same quarter a year earlier

    d(q) = w(q) - w(q-4)

the surprise is d(q) less the mean of d(q-1) … d(q-8), divided by their
standard deviation (n − 1). All eight must exist: a gap gives no value.

Both legs of d(q) come from one revenue concept, the first of CONCEPTS that
has both; filings repeat the year-earlier figure, so a change of concept
(new revenue standard, 2018) is bridged by the filing's own comparative.

Input: the file fetch_revenue.py writes. Output: rows of the outcome format
(validate.py) with the measure revenue_surprise and the accession number of
the quarter's own filing. Held-out quarters are only written with
--held-out, which belongs to the one opening of that period.

Usage:  python3 surprise.py [--revenue data/revenue.csv] [--out data/revenue_surprise.csv]
Standard library only.
"""

from __future__ import annotations

import argparse
import csv
import math
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "measurement"))

from fill import FiscalCalendar  # noqa: E402

HISTORY = 8
HELD_OUT_FROM = date(2025, 1, 1)
# In this order; general knowledge of the US-GAAP taxonomy, to be checked at
# the filings when the data set is built.
CONCEPTS = (
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet",
    "SalesRevenueGoodsNet",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
)


@dataclass(frozen=True)
class Revenue:
    ticker: str
    start: date
    end: date
    concept: str
    usd: float
    accession: str
    downloaded_on: str

    @property
    def per_week(self) -> float:
        return self.usd / (((self.end - self.start).days + 1) / 7)


@dataclass(frozen=True)
class Surprise:
    ticker: str
    period_end: date
    value: float
    accession: str
    downloaded_on: str


def standardised(change: float, history: list[float]) -> float | None:
    """None if the history has the wrong length or does not vary."""
    if len(history) != HISTORY:
        return None
    mean = sum(history) / HISTORY
    sd = math.sqrt(sum((d - mean) ** 2 for d in history) / (HISTORY - 1))
    scale = max(abs(d) for d in history)
    return None if sd <= 1e-12 * scale else (change - mean) / sd


def surprises(rows: list[Revenue], calendar: FiscalCalendar) -> list[Surprise]:
    by_firm: dict[str, dict[tuple[str, date], Revenue]] = defaultdict(dict)
    for r in rows:
        by_firm[r.ticker][(r.concept, r.end)] = r
    out = []
    for ticker, found in sorted(by_firm.items()):
        ends = calendar.ends.get(ticker, [])
        changes: dict[int, tuple[float, Revenue]] = {}
        for q in range(4, len(ends)):
            before = calendar.year_earlier(ticker, q)
            if before is None:
                continue
            for concept in CONCEPTS:
                now = found.get((concept, ends[q]))
                then = found.get((concept, ends[before]))
                if now and then:
                    changes[q] = (now.per_week - then.per_week, now)
                    break
        for q, (change, now) in sorted(changes.items()):
            # Consecutive indices are consecutive quarters only without a gap
            # in the firm's list of quarter ends.
            if any(calendar.quarter(ticker, ends[k]) != k for k in range(q - HISTORY + 1, q + 1) if k > 0):
                continue
            history = [changes[k][0] for k in range(q - HISTORY, q) if k in changes]
            value = standardised(change, history)
            if value is not None:
                out.append(Surprise(ticker, ends[q], value, now.accession, now.downloaded_on))
    return out


def read_revenue(path: Path) -> list[Revenue]:
    with path.open(encoding="utf-8", newline="") as f:
        return [
            Revenue(
                r["ticker"],
                date.fromisoformat(r["period_start"]),
                date.fromisoformat(r["period_end"]),
                r["concept"],
                float(r["revenue_usd"]),
                r["accession"],
                r["downloaded_on"],
            )
            for r in csv.DictReader(f)
        ]


def write(path: Path, rows: list[Surprise]) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["ticker", "period_end", "measure", "value", "accession", "downloaded_on"])
        for r in rows:
            w.writerow(
                [r.ticker, r.period_end.isoformat(), "revenue_surprise",
                 f"{r.value:.4f}", r.accession, r.downloaded_on]
            )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--revenue", type=Path, default=HERE / "data" / "revenue.csv")
    ap.add_argument("--periods", type=Path, default=HERE / "data" / "fiscal_periods.csv")
    ap.add_argument("--out", type=Path, default=HERE / "data" / "revenue_surprise.csv")
    ap.add_argument("--held-out", action="store_true", help="also write the held-out quarters")
    args = ap.parse_args()
    rows = surprises(read_revenue(args.revenue), FiscalCalendar.read(args.periods))
    if not args.held_out:
        rows = [r for r in rows if r.period_end < HELD_OUT_FROM]
    write(args.out, rows)
    print(f"{len(rows)} quarters with a surprise")
    return 0


if __name__ == "__main__":
    sys.exit(main())
