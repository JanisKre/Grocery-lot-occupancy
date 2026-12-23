"""Checks a file of reported outcomes before anybody uses it.

One row per value (CSV, UTF-8), collected by hand from the earnings
releases (exhibit 99.1 of the 8-K):

    ticker          as in datasets/data/firms.csv
    period_end      end of the fiscal quarter, YYYY-MM-DD, as in
                    data/fiscal_periods.csv
    measure         transactions      Y1, growth of comparable transactions, percent
                    comparable_sales  Y2, growth of comparable sales, percent
                    revenue_surprise  Y3, written by surprise.py, standard deviations
    value           a number with a decimal point, no percent sign
    accession       SEC accession number of the filing, 0000104169-24-000001
    downloaded_on   the day the filing was read, YYYY-MM-DD

More columns (a note, the sentence of the release) are allowed and ignored.
A value the firm did not state has no row: never a zero, never a guess.

The desktop app reads the same format by the same rules
(desktop-app/src/main/services/outcomes/outcome-file.ts); the cases in
tests/outcome_cases.json are tested in both.

Messages name rows, never values, so a check reveals nothing of the
held-out period.

Usage:  python3 validate.py outcomes.csv
Standard library only.
"""

from __future__ import annotations

import csv
import math
import re
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
HELD_OUT_FROM = date(2025, 1, 1)
COLUMNS = ("ticker", "period_end", "measure", "value", "accession", "downloaded_on")
# Smallest and largest value that is not a slip of the pen.
RANGES = {
    "transactions": (-100.0, 500.0),
    "comparable_sales": (-100.0, 500.0),
    "revenue_surprise": (-100.0, 100.0),
}
ACCESSION = re.compile(r"\d{10}-\d{2}-\d{6}")
DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
NUMBER = re.compile(r"[+-]?\d+(\.\d+)?")


@dataclass(frozen=True)
class Outcome:
    ticker: str
    period_end: date
    measure: str
    value: float
    accession: str
    downloaded_on: date


def read_day(text: str) -> date | None:
    try:
        return date.fromisoformat(text) if DAY.fullmatch(text) else None
    except ValueError:
        return None


def read_periods(path: Path = HERE / "data" / "fiscal_periods.csv") -> dict[str, set[date]]:
    out: dict[str, set[date]] = defaultdict(set)
    with path.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            out[row["ticker"]].add(date.fromisoformat(row["period_end"]))
    return dict(out)


def check_row(row: dict[str, str], periods: dict[str, set[date]], today: date):
    """The outcome of a row, or the code of its first problem."""
    get = lambda name: (row.get(name) or "").strip()  # noqa: E731
    ticker = get("ticker").upper()
    if ticker not in periods:
        return "unknown-ticker"
    end = read_day(get("period_end"))
    if end is None:
        return "bad-date"
    if end not in periods[ticker]:
        return "unknown-quarter"
    measure = get("measure")
    if measure not in RANGES:
        return "unknown-measure"
    text = get("value")
    if not NUMBER.fullmatch(text) or not math.isfinite(float(text)):
        return "bad-value"
    low, high = RANGES[measure]
    if not low <= float(text) <= high:
        return "value-out-of-range"
    if not ACCESSION.fullmatch(get("accession")):
        return "bad-accession"
    read_on = read_day(get("downloaded_on"))
    if read_on is None:
        return "bad-date"
    if read_on > today:
        return "future-date"
    if read_on <= end:
        return "read-before-quarter-end"
    return Outcome(ticker, end, measure, float(text), get("accession"), read_on)


def check(
    lines: list[str], periods: dict[str, set[date]], today: date
) -> tuple[list[Outcome], list[tuple[str, int | None]]]:
    """(values, problems); a problem is a code and its row (header = 1).

    The file is taken as a whole or not at all: with a problem there are no
    values.
    """
    reader = csv.DictReader(lines)
    names = [n.strip() for n in reader.fieldnames or []]
    reader.fieldnames = names
    problems: list[tuple[str, int | None]] = [
        ("missing-column", None) for c in COLUMNS if c not in names
    ]
    if problems:
        return [], problems
    out: list[Outcome] = []
    seen: set[tuple[str, date, str]] = set()
    for row in reader:
        if not any((v or "").strip() for k, v in row.items() if isinstance(v, str)):
            continue
        found = check_row(row, periods, today)
        if isinstance(found, str):
            problems.append((found, reader.line_num))
            continue
        key = (found.ticker, found.period_end, found.measure)
        if key in seen:
            problems.append(("duplicate", reader.line_num))
        seen.add(key)
        out.append(found)
    if not out and not problems:
        problems.append(("no-rows", None))
    return ([] if problems else out), problems


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: python3 validate.py outcomes.csv")
        return 2
    lines = Path(sys.argv[1]).read_text(encoding="utf-8-sig").splitlines(keepends=True)
    values, problems = check(lines, read_periods(), date.today())
    for code, row in problems:
        print(code if row is None else f"row {row}: {code}")
    if problems:
        return 1
    held_out = sum(1 for v in values if v.period_end >= HELD_OUT_FROM)
    print(f"{len(values)} values, {held_out} of them in the held-out period")
    with (HERE / "disclosure.csv").open(encoding="utf-8", newline="") as f:
        stated = {r["ticker"]: r["states_transaction_growth"] for r in csv.DictReader(f)}
    for ticker in sorted({v.ticker for v in values if v.measure == "transactions"}):
        if stated.get(ticker) != "yes":
            print(f"note: {ticker} has transactions, but disclosure.csv does not say 'yes'")
    return 0


if __name__ == "__main__":
    sys.exit(main())
