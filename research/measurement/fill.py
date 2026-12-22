"""From vehicle counts per store-image to ΔFill per firm and fiscal quarter.

Implements the aggregation of research/SPECIFICATION.md, section 4:

1. store-quarter: mean fill of a store's images within the firm's fiscal
   quarter;
2. same-store change: store-quarter minus the same store four fiscal
   quarters earlier, both legs with the same outline and source class;
3. firm-quarter ΔFill: capacity-weighted mean of the changes in percentage
   points of capacity, missing below 30 pairs;

and the two further measures: the scene-adjusted fill (a store's fill less
the mean fill of other firms' stores in the same scene within 15 km) and
the off-lot count (placebo).

Not implemented here: the adjustment for weekday and holiday windows. It
needs the first US counts and is fixed in the measurement protocol.

Input, one row per included store-image (CSV):
    store, ticker, captured_at, scene, source_class, outline, count,
    capacity, lat, lon[, off_lot_per_ha]
`scene` is the app's scene key (capture date plus provider family),
`source_class` is orthophoto or satellite, `outline` identifies the lot
outline the count was made in.

Usage:
    python3 fill.py --images images.csv [--measure fill|scene|off_lot]
                    [--periods ../outcomes/data/fiscal_periods.csv]
                    [--out firm_quarters.csv]

Standard library only.
"""

from __future__ import annotations

import argparse
import bisect
import csv
import math
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
MIN_PAIRS = 30
SCENE_RADIUS_KM = 15.0
# Four fiscal quarters span 52 or 53 weeks; anything else is a gap in the
# firm's list of quarter ends and gives no pair.
YEAR_DAYS = (357, 378)
QUARTER_DAYS = (75, 125)


@dataclass(frozen=True)
class StoreImage:
    store: str
    ticker: str
    captured: date
    scene: str
    source_class: str
    outline: str
    count: float
    capacity: float
    lat: float
    lon: float
    off_lot: float | None = None

    @property
    def fill(self) -> float:
        return self.count / self.capacity


@dataclass(frozen=True)
class Change:
    ticker: str
    period_end: date
    store: str
    change: float
    capacity: float


@dataclass(frozen=True)
class FirmQuarter:
    ticker: str
    period_end: date
    pairs: int
    delta: float | None  # None below MIN_PAIRS
    se: float | None


# ----------------------------------------------------------------- fiscal time


class FiscalCalendar:
    """Fiscal quarter ends per firm, from the 10-Q and 10-K report dates."""

    def __init__(self, ends: dict[str, list[date]]):
        self.ends = {t: sorted(set(d)) for t, d in ends.items()}

    @classmethod
    def read(cls, path: Path) -> "FiscalCalendar":
        ends: dict[str, list[date]] = defaultdict(list)
        with path.open(encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                ends[row["ticker"]].append(date.fromisoformat(row["period_end"]))
        return cls(ends)

    def quarter(self, ticker: str, day: date) -> int | None:
        """Index of the fiscal quarter that contains `day`, or None.

        A quarter runs from the day after the previous quarter's end to its
        own end, both included. None if the firm has no quarter there or the
        quarter's length is implausible (a missing or mis-dated filing).
        """
        ends = self.ends.get(ticker, [])
        i = bisect.bisect_left(ends, day)
        if i == 0 or i >= len(ends):
            return None
        length = (ends[i] - ends[i - 1]).days
        if not QUARTER_DAYS[0] <= length <= QUARTER_DAYS[1]:
            return None
        return i

    def year_earlier(self, ticker: str, i: int) -> int | None:
        ends = self.ends[ticker]
        if i < 4:
            return None
        span = (ends[i] - ends[i - 4]).days
        return i - 4 if YEAR_DAYS[0] <= span <= YEAR_DAYS[1] else None

    def end(self, ticker: str, i: int) -> date:
        return self.ends[ticker][i]


# -------------------------------------------------------------------- measures


def km(a: StoreImage, b: StoreImage) -> float:
    """Great-circle distance in kilometres."""
    p1, p2 = math.radians(a.lat), math.radians(b.lat)
    dp, dl = p2 - p1, math.radians(b.lon - a.lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0088 * math.asin(math.sqrt(h))


def scene_adjusted(
    images: list[StoreImage], radius_km: float = SCENE_RADIUS_KM
) -> list[tuple[StoreImage, float]]:
    """Fill less the mean fill of other firms' stores in the same scene.

    An image without such a store within the radius is dropped.
    """
    by_scene: dict[str, list[StoreImage]] = defaultdict(list)
    for im in images:
        by_scene[im.scene].append(im)
    out: list[tuple[StoreImage, float]] = []
    for im in images:
        peers = [
            p.fill
            for p in by_scene[im.scene]
            if p.ticker != im.ticker and km(im, p) <= radius_km
        ]
        if peers:
            out.append((im, im.fill - sum(peers) / len(peers)))
    return out


def values(images: list[StoreImage], measure: str) -> list[tuple[StoreImage, float]]:
    if measure == "fill":
        return [(im, im.fill) for im in images]
    if measure == "scene":
        return scene_adjusted(images)
    if measure == "off_lot":
        return [(im, im.off_lot) for im in images if im.off_lot is not None]
    raise ValueError(f"unknown measure {measure!r}")


# ----------------------------------------------------------------- aggregation


def same_store_changes(
    valued: list[tuple[StoreImage, float]], calendar: FiscalCalendar
) -> list[Change]:
    """Steps 1 and 2: one change per store and fiscal quarter."""
    # (ticker, store, source class, outline) → quarter → values, capacities
    cells: dict[tuple, dict[int, list[tuple[float, float]]]] = defaultdict(
        lambda: defaultdict(list)
    )
    for im, value in valued:
        q = calendar.quarter(im.ticker, im.captured)
        if q is None:
            continue
        key = (im.ticker, im.store, im.source_class, im.outline)
        cells[key][q].append((value, im.capacity))

    # A store can have a pair in both source classes: their mean is the change.
    per_store: dict[tuple[str, str, int], list[tuple[float, float]]] = defaultdict(list)
    for (ticker, store, _source, _outline), quarters in cells.items():
        for q, now in quarters.items():
            before_q = calendar.year_earlier(ticker, q)
            if before_q is None or before_q not in quarters:
                continue
            before = quarters[before_q]
            change = _mean(v for v, _ in now) - _mean(v for v, _ in before)
            per_store[(ticker, store, q)].append((change, _mean(c for _, c in now)))
    return [
        Change(
            ticker,
            calendar.end(ticker, q),
            store,
            _mean(c for c, _ in parts),
            _mean(k for _, k in parts),
        )
        for (ticker, store, q), parts in sorted(per_store.items())
    ]


def firm_quarters(changes: list[Change], min_pairs: int = MIN_PAIRS) -> list[FirmQuarter]:
    """Step 3: capacity-weighted mean change per firm and fiscal quarter."""
    groups: dict[tuple[str, date], list[Change]] = defaultdict(list)
    for c in changes:
        groups[(c.ticker, c.period_end)].append(c)
    out = []
    for (ticker, end), rows in sorted(groups.items()):
        n = len(rows)
        if n < min_pairs:
            out.append(FirmQuarter(ticker, end, n, None, None))
            continue
        total = sum(r.capacity for r in rows)
        mean = sum(r.capacity * r.change for r in rows) / total
        # Standard error of a weighted mean (ratio estimator), n − 1 correction.
        var = sum((r.capacity * (r.change - mean)) ** 2 for r in rows) / total**2
        se = math.sqrt(var * n / (n - 1)) if n > 1 else None
        out.append(FirmQuarter(ticker, end, n, mean, se))
    return out


def delta_fill(
    images: list[StoreImage],
    calendar: FiscalCalendar,
    measure: str = "fill",
    min_pairs: int = MIN_PAIRS,
) -> list[FirmQuarter]:
    return firm_quarters(same_store_changes(values(images, measure), calendar), min_pairs)


def _mean(xs) -> float:
    xs = list(xs)
    return sum(xs) / len(xs)


# ------------------------------------------------------------------------- cli


def read_images(path: Path) -> list[StoreImage]:
    out = []
    with path.open(encoding="utf-8", newline="") as f:
        for n, row in enumerate(csv.DictReader(f), 2):
            capacity = float(row["capacity"])
            if capacity <= 0:
                raise ValueError(f"{path}:{n}: capacity must be positive")
            off = row.get("off_lot_per_ha", "")
            out.append(
                StoreImage(
                    store=row["store"],
                    ticker=row["ticker"],
                    captured=date.fromisoformat(row["captured_at"]),
                    scene=row["scene"],
                    source_class=row["source_class"],
                    outline=row["outline"],
                    count=float(row["count"]),
                    capacity=capacity,
                    lat=float(row["lat"]),
                    lon=float(row["lon"]),
                    off_lot=float(off) if off not in ("", None) else None,
                )
            )
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", type=Path, required=True)
    ap.add_argument("--measure", choices=["fill", "scene", "off_lot"], default="fill")
    ap.add_argument(
        "--periods",
        type=Path,
        default=HERE.parent / "outcomes" / "data" / "fiscal_periods.csv",
    )
    ap.add_argument("--out", type=Path, default=Path("firm_quarters.csv"))
    args = ap.parse_args()

    rows = delta_fill(read_images(args.images), FiscalCalendar.read(args.periods), args.measure)
    # Fill and scene-adjusted fill are shares of capacity: report in points.
    scale = 1.0 if args.measure == "off_lot" else 100.0
    with args.out.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["ticker", "period_end", "measure", "pairs", "delta", "se"])
        for r in rows:
            w.writerow(
                [
                    r.ticker,
                    r.period_end.isoformat(),
                    args.measure,
                    r.pairs,
                    "" if r.delta is None else f"{r.delta * scale:.4f}",
                    "" if r.se is None else f"{r.se * scale:.4f}",
                ]
            )
    usable = sum(1 for r in rows if r.delta is not None)
    print(f"{len(rows)} firm-quarters, {usable} with at least {MIN_PAIRS} pairs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
