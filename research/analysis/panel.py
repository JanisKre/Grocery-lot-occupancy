"""Loads the change in fill and the outcomes, with the study's two guards.

1. A file with outcomes of real firms is refused while the specification is
   not frozen (../outcomes/freeze.py reads its freeze table). Invented firms,
   those not in datasets/data/firms.csv, may always be loaded.
2. Outcomes of quarters ending on or after 1 January 2025 are not read
   without `held_out=True`: their values are skipped, only their number is
   kept. A file is never read "by accident" beyond the in-sample period.

Fill (from ../measurement/fill.py):   ticker, period_end, measure, weights, pairs, delta, se
Outcomes (as ../outcomes/validate.py): ticker, period_end, measure, value
with the measures
    transactions Y1, comparable_sales Y2, revenue_surprise Y3,
    announcement_return Y4, announcement_return_placebo (placebo 3)

Standard library only.
"""

from __future__ import annotations

import csv
import math
import sys
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
RESEARCH = HERE.parent
for folder in ("measurement", "outcomes"):
    sys.path.insert(0, str(RESEARCH / folder))

from fill import MIN_PAIRS, FiscalCalendar  # noqa: E402
from freeze import SPECIFICATION, require_frozen  # noqa: E402

FIRMS = RESEARCH.parent / "datasets" / "data" / "firms.csv"
PERIODS = RESEARCH / "outcomes" / "data" / "fiscal_periods.csv"
WINDOW = (date(2017, 1, 1), date(2026, 9, 30))
HELD_OUT_FROM = date(2025, 1, 1)
OUTCOMES = {
    "y1": "transactions",
    "y2": "comparable_sales",
    "y3": "revenue_surprise",
    "y4": "announcement_return",
    "y4_placebo": "announcement_return_placebo",
}
MERGED_SEGMENT = "home_hardlines"
MIN_SEGMENT_FIRMS = 5

Key = tuple[str, date]


@dataclass(frozen=True)
class Delta:
    value: float
    se: float
    pairs: int


@dataclass
class Outcomes:
    values: dict[str, dict[Key, float]]
    held_out_withheld: int  # rows skipped unread


def read_firms(path: Path = FIRMS) -> dict[str, dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as f:
        return {r["ticker"]: r for r in csv.DictReader(f)}


def in_window(end: date) -> bool:
    return WINDOW[0] <= end <= WINDOW[1]


def is_held_out(end: date) -> bool:
    return end >= HELD_OUT_FROM


def read_fill(path: Path, measure: str) -> dict[Key, Delta]:
    """Firm-quarters of the study window with a value (30 pairs or more)."""
    out: dict[Key, Delta] = {}
    with path.open(encoding="utf-8", newline="") as f:
        for n, row in enumerate(csv.DictReader(f), 2):
            if row["measure"] != measure:
                raise ValueError(f"{path}:{n}: measure {row['measure']!r}, not {measure!r}")
            if row.get("weights", "capacity") != "capacity":
                raise ValueError(f"{path}:{n}: the study's tests take capacity weights only")
            key = (row["ticker"], date.fromisoformat(row["period_end"]))
            if key in out:
                raise ValueError(f"{path}:{n}: {key[0]} {key[1]} appears twice")
            if row["delta"] == "" or not in_window(key[1]):
                continue
            pairs = int(row["pairs"])
            if pairs < MIN_PAIRS:
                raise ValueError(f"{path}:{n}: a value with fewer than {MIN_PAIRS} pairs")
            out[key] = Delta(float(row["delta"]), float(row["se"]), pairs)
    return out


def read_outcomes(
    paths: list[Path],
    held_out: bool = False,
    firms: dict[str, dict[str, str]] | None = None,
    specification: Path = SPECIFICATION,
) -> Outcomes:
    real = set(read_firms() if firms is None else firms)
    names = {v: k for k, v in OUTCOMES.items()}
    out = Outcomes({k: {} for k in OUTCOMES}, 0)
    for path in paths:
        # The guard looks at the tickers before any value is parsed.
        with path.open(encoding="utf-8-sig", newline="") as f:
            if any((r["ticker"] or "").strip().upper() in real for r in csv.DictReader(f)):
                require_frozen(specification)
        with path.open(encoding="utf-8-sig", newline="") as f:
            for n, row in enumerate(csv.DictReader(f), 2):
                key = (row["ticker"].strip().upper(), date.fromisoformat(row["period_end"]))
                if row["measure"] not in names:
                    raise ValueError(f"{path}:{n}: unknown measure {row['measure']!r}")
                if not in_window(key[1]):
                    continue
                if is_held_out(key[1]) and not held_out:
                    out.held_out_withheld += 1
                    continue
                column = out.values[names[row["measure"]]]
                if key in column:
                    raise ValueError(f"{path}:{n}: {key[0]} {key[1]} appears twice")
                value = float(row["value"])
                if not math.isfinite(value):
                    raise ValueError(f"{path}:{n}: the value is not a number")
                column[key] = value
    return out


def calendar_quarter(previous_end: date, end: date) -> str:
    """Calendar quarter of the fiscal quarter's midpoint (as in the app)."""
    first = previous_end + timedelta(1)
    mid = first + timedelta((end - first).days // 2)
    return f"{mid.year}Q{(mid.month + 2) // 3}"


def calendar_quarters(calendar: FiscalCalendar, keys) -> dict[Key, str]:
    """Firm-quarters whose fiscal quarter is not known are left out."""
    out = {}
    for ticker, end in keys:
        i = calendar.quarter(ticker, end)
        if i is not None and calendar.end(ticker, i) == end:
            out[(ticker, end)] = calendar_quarter(calendar.end(ticker, i - 1), end)
    return out


def segments_of(tickers, firms: dict[str, dict[str, str]]) -> dict[str, str]:
    """Segment per firm; one with fewer than 5 firms joins home and hardlines."""
    segment = {t: firms[t]["segment"] for t in set(tickers)}
    count: dict[str, int] = {}
    for s in segment.values():
        count[s] = count.get(s, 0) + 1
    return {
        t: s if count[s] >= MIN_SEGMENT_FIRMS else MERGED_SEGMENT
        for t, s in segment.items()
    }
