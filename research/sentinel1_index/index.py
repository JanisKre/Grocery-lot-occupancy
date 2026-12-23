"""ΔS1: change in lot backscatter on a year earlier, per firm and fiscal quarter.

    python3 index.py                          # data/panel_backscatter.csv
    python3 index.py --signal roof            # placebo
    python3 index.py --passes data/panel_morning_backscatter.csv   # placebo
    python3 index.py --no-winter              # robustness

Rules and standard error: PROTOCOL.md, "Signal and aggregation". In decibels;
never to be mixed with vehicle counts.
"""

from __future__ import annotations

import argparse
import csv
import math
import statistics
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import panel
from fill import FiscalCalendar  # ../measurement

MIN_VALID = 0.9
ROOF_JUMP_DB = 3.0
MIN_PASSES = 3
MIN_STORES = 30
MIN_DATES = 10
PERIODS = panel.RESEARCH / "outcomes" / "data" / "fiscal_periods.csv"


@dataclass(frozen=True)
class Pass:
    ticker: str
    store: str
    orbit: int
    day: date
    lot: float  # dB
    roof: float  # dB
    group: str = "panel"

    def value(self, signal: str) -> float:
        return {"lot_minus_roof": self.lot - self.roof, "lot": self.lot, "roof": self.roof}[signal]


@dataclass(frozen=True)
class Change:
    """One store's change, with every pass's share in it."""

    ticker: str
    store: str
    quarter: int
    change: float
    parts: tuple[tuple[date, float], ...]  # (date, weight × scaled deviation)


@dataclass(frozen=True)
class FirmQuarter:
    ticker: str
    period_end: date
    stores: int
    dates: int
    delta: float | None
    se: float | None


def decibel(row: dict, area: str) -> float | None:
    try:
        value, valid = float(row[f"{area}_vv"]), float(row[f"{area}_valid_vv"])
    except (KeyError, ValueError):
        return None
    return 10 * math.log10(value) if valid >= MIN_VALID and value > 0 else None


def read_passes(path: Path) -> list[Pass]:
    out = []
    with path.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            lot, roof = decibel(r, "lot"), decibel(r, "roof")
            if lot is not None and roof is not None:
                out.append(Pass(r["ticker"], r["store"], int(r["orbit"]),
                                date.fromisoformat(r["day"]), lot, roof, r["group"]))
    return out


def admitted(passes: list[Pass]) -> list[Pass]:
    """Without holidays and without passes whose roof is out of the ordinary."""
    series: dict[tuple, list[Pass]] = defaultdict(list)
    for p in passes:
        if not panel.left_out(p.day):
            series[(p.store, p.orbit)].append(p)
    out = []
    for rows in series.values():
        usual = statistics.median(p.roof for p in rows)
        out += [p for p in rows if abs(p.roof - usual) <= ROOF_JUMP_DB]
    return out


def same_store(now: list[tuple[date, float]], before: list[tuple[date, float]]
               ) -> tuple[float, tuple[tuple[date, float], ...]] | None:
    """Change between two sets of passes of one store and orbit, by day type."""
    def by_type(rows):
        out = defaultdict(list)
        for row in rows:
            out[row[0].weekday() >= 5].append(row)
        return out

    a, b = by_type(now), by_type(before)
    both = sorted(set(a) & set(b))
    used_a = [r for k in both for r in a[k]]
    used_b = [r for k in both for r in b[k]]
    if min(len(used_a), len(used_b)) < MIN_PASSES:
        return None
    weight = {k: len(a[k]) * len(b[k]) / (len(a[k]) + len(b[k])) for k in both}
    total = sum(weight.values())
    change = sum(weight[k] / total * (statistics.fmean(v for _, v in a[k])
                                      - statistics.fmean(v for _, v in b[k])) for k in both)
    parts = []
    for sign, side, used in ((1, a, used_a), (-1, b, used_b)):
        centre = statistics.fmean(v for _, v in used)
        scale = math.sqrt(len(used) / (len(used) - 1))
        for k in both:
            share = sign * weight[k] / total / len(side[k])
            parts += [(day, share * scale * (v - centre)) for day, v in side[k]]
    return change, tuple(parts)


def changes(passes: list[Pass], calendar: FiscalCalendar, signal: str) -> list[Change]:
    cells: dict[tuple, dict[int, list[tuple[date, float]]]] = defaultdict(
        lambda: defaultdict(list))
    for p in sorted(passes, key=lambda p: (p.ticker, p.store, p.day)):
        q = calendar.quarter(p.ticker, p.day)
        if q is not None:
            cells[(p.ticker, p.store, p.orbit)][q].append((p.day, p.value(signal)))
    out = []
    for (ticker, store, _), quarters in sorted(cells.items()):
        for q, now in sorted(quarters.items()):
            earlier = calendar.year_earlier(ticker, q)
            result = same_store(now, quarters.get(earlier, [])) if earlier is not None else None
            if result:
                out.append(Change(ticker, store, q, *result))
    return out


def mean_and_se(rows: list[Change]) -> tuple[float, float]:
    """Mean change with a standard error clustered by store and by date."""
    n = len(rows)
    mean = statistics.fmean(r.change for r in rows)
    v_store = sum((r.change - mean) ** 2 for r in rows) / n**2 * n / (n - 1)
    per_date: dict[date, float] = defaultdict(float)
    v_both = 0.0
    for r in rows:
        for day, part in r.parts:
            per_date[day] += part / n
            v_both += (part / n) ** 2
    v_date = sum(x * x for x in per_date.values())
    return mean, math.sqrt(max(v_store + v_date - v_both, v_store, v_date))


def firm_quarters(rows: list[Change], calendar: FiscalCalendar) -> list[FirmQuarter]:
    groups: dict[tuple[str, int], list[Change]] = defaultdict(list)
    for r in rows:
        groups[(r.ticker, r.quarter)].append(r)
    out = []
    for (ticker, q), mine in sorted(groups.items()):
        dates = len({day for r in mine for day, _ in r.parts})
        enough = len(mine) >= MIN_STORES and dates >= MIN_DATES
        value = mean_and_se(mine) if enough else (None, None)
        out.append(FirmQuarter(ticker, calendar.end(ticker, q), len(mine), dates, *value))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--passes", type=Path, default=panel.DATA / "panel_backscatter.csv")
    ap.add_argument("--signal", choices=["lot_minus_roof", "lot", "roof"],
                    default="lot_minus_roof")
    ap.add_argument("--no-winter", action="store_true",
                    help="only passes from April to September")
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    if not args.passes.exists():
        raise SystemExit(f"{args.passes} is missing: plan.py, then read_passes.py --start")
    passes = admitted(read_passes(args.passes))
    if args.no_winter:
        passes = [p for p in passes if 4 <= p.day.month <= 9]
    calendar = FiscalCalendar.read(PERIODS)
    rows = firm_quarters(changes(passes, calendar, args.signal), calendar)
    out = args.out or panel.DATA / f"{args.passes.stem}_{args.signal}_index.csv"
    with out.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["ticker", "period_end", "signal", "stores", "dates", "delta_db", "se_db"])
        for r in rows:
            w.writerow([r.ticker, r.period_end, args.signal, r.stores, r.dates,
                        "" if r.delta is None else f"{r.delta:.4f}",
                        "" if r.se is None else f"{r.se:.4f}"])
    print(f"{len(rows)} firm-quarters, {sum(r.delta is not None for r in rows)} with a value; "
          f"{out}")


if __name__ == "__main__":
    main()
