"""From vehicle counts per store-image to ΔFill per firm and fiscal quarter.

Implements the aggregation of research/SPECIFICATION.md, section 4:

1. store-quarter: mean fill of a store's images within the firm's fiscal
   quarter;
2. same-store change: store-quarter minus the same store four fiscal
   quarters earlier, both legs with the same outline and source class;
3. firm-quarter ΔFill: capacity-weighted mean of the changes in percentage
   points of capacity, missing below 30 pairs;

and three further measures: the day-adjusted fill (`day_adjusted`: weekday
by firm, US holiday windows, source class and store effects), the
scene-adjusted fill (a store's fill less the mean fill of other firms'
stores in the same scene within 15 km) and the off-lot count (placebo).

Robustness: equal weights and weights by census region instead of capacity,
and a bootstrap interval over stores. The app calculates the same in
desktop-app/src/shared/analysis/; tests/reference_vector.json is tested in
both.

Input, one row per included store-image (CSV):
    store, ticker, captured_at, scene, source_class, outline, count,
    capacity, lat, lon[, off_lot_per_ha][, state]
`scene` is the app's scene key (capture date plus provider family),
`source_class` is orthophoto or satellite, `outline` identifies the lot
outline the count was made in.

Usage:
    python3 fill.py --images images.csv [--measure fill|day|scene|off_lot]
                    [--weights capacity|equal|region]
                    [--stores ../../datasets/data/retail_stores_us_all.csv ...]
                    [--periods ../outcomes/data/fiscal_periods.csv]
                    [--out firm_quarters.csv]

Standard library only.
"""

from __future__ import annotations

import argparse
import bisect
import csv
import functools
import math
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
MIN_PAIRS = 30
SCENE_RADIUS_KM = 15.0
# Four fiscal quarters span 52 or 53 weeks; anything else is a gap in the
# firm's list of quarter ends and gives no pair.
YEAR_DAYS = (357, 378)
QUARTER_DAYS = (75, 125)

# What a weekday or holiday effect needs to be told apart from the stores and
# days it was seen on: stores with an image inside and one outside the group,
# and different capture days (one satellite pass covers many stores at once).
MIN_EFFECT_STORES = 10
MIN_EFFECT_DAYS = 5
# A pivot this small next to its column's own sum of squares is none.
ALIASED = 1e-9
HOLIDAY_WINDOWS = (
    "easter",  # Thursday before to Monday after Easter Sunday
    "memorial-day",  # Friday before to the holiday
    "independence-day",  # 2 to 5 July
    "labor-day",  # Friday before to the holiday
    "before-thanksgiving",  # Saturday to Wednesday before
    "thanksgiving",  # Thanksgiving to the Sunday after
    "before-christmas",  # 18 to 24 December
    "christmas-day",  # for firms whose closing days are not known
    "after-christmas",  # 26 December to 1 January
)

MIN_REGION_PAIRS = 5
REGIONS = {
    "northeast": "CT ME MA NH RI VT NJ NY PA",
    "midwest": "IL IN MI OH WI IA KS MN MO NE ND SD",
    "south": "DE FL GA MD NC SC VA DC WV AL KY MS TN AR LA OK TX",
    "west": "AZ CO ID MT NV NM UT WY AK CA HI OR WA",
}
REGION_OF = {state: r for r, states in REGIONS.items() for state in states.split()}

SEED = 20261221
BOOTSTRAP_DRAWS = 1999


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
    state: str = ""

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
    state: str = ""


@dataclass(frozen=True)
class FirmQuarter:
    ticker: str
    period_end: date
    pairs: int
    delta: float | None  # None below MIN_PAIRS
    se: float | None
    low: float | None = None  # 95 % bootstrap interval over stores
    high: float | None = None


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


def easter(year: int) -> date:
    """Easter Sunday (Gregorian)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (b - (b + 8) // 25 + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    month, day = divmod(h + m - 7 * n + 114, 31)
    return date(year, month, day + 1)


@functools.lru_cache(maxsize=None)
def _holiday_days(year: int) -> dict[date, str]:
    def nth(month: int, weekday: int, n: int) -> date:
        first = date(year, month, 1)
        return first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (n - 1))

    memorial = date(year, 5, 31)
    memorial -= timedelta(days=memorial.weekday())
    thanksgiving = nth(11, 3, 4)
    windows = [
        ("easter", easter(year) - timedelta(days=3), 5),
        ("memorial-day", memorial - timedelta(days=3), 4),
        ("independence-day", date(year, 7, 2), 4),
        ("labor-day", nth(9, 0, 1) - timedelta(days=3), 4),
        ("before-thanksgiving", thanksgiving - timedelta(days=5), 5),
        ("thanksgiving", thanksgiving, 4),
        ("before-christmas", date(year, 12, 18), 7),
        ("christmas-day", date(year, 12, 25), 1),
        ("after-christmas", date(year, 12, 26), 6),
        ("after-christmas", date(year, 1, 1), 1),
    ]
    return {
        start + timedelta(days=i): name
        for name, start, length in windows
        for i in range(length)
    }


def holiday_window(day: date) -> str | None:
    return _holiday_days(day.year).get(day)


def _supported(images: list[StoreImage]) -> list[bool]:
    """Which images have a known day effect.

    Groups (a weekday at a firm, a holiday window at all firms) without
    enough support are dropped together, and the rest is looked at again
    until nothing changes. A firm with images of a single weekday needs no
    weekday effect.
    """
    active = [True] * len(images)
    groups: dict[tuple, list[int]] = defaultdict(list)
    for i, im in enumerate(images):
        groups[("weekday", im.ticker, im.captured.weekday())].append(i)
        window = holiday_window(im.captured)
        if window:
            groups[("holiday", window)].append(i)
    while True:
        live = {k: [i for i in g if active[i]] for k, g in groups.items()}
        live = {k: g for k, g in live.items() if g}
        per_store = Counter(
            (im.ticker, im.store) for im, on in zip(images, active) if on
        )
        weekdays = Counter(k[1] for k in live if k[0] == "weekday")
        failing = []
        for key, group in live.items():
            if key[0] == "weekday" and weekdays[key[1]] == 1:
                continue
            inside = Counter((images[i].ticker, images[i].store) for i in group)
            linked = {s for s, n in inside.items() if per_store[s] > n}
            days = {
                images[i].captured
                for i in group
                if (images[i].ticker, images[i].store) in linked
            }
            if len(linked) < MIN_EFFECT_STORES or len(days) < MIN_EFFECT_DAYS:
                failing.append(group)
        if not failing:
            return active
        for group in failing:
            for i in group:
                active[i] = False


def _solve(a: list[list[float]], c: list[float]) -> list[float]:
    """Solves the symmetric system a b = c in place.

    A column that is a combination of earlier ones gets the coefficient 0;
    which one that is changes no difference between two images of a store.
    """
    k = len(c)
    own = [a[j][j] for j in range(k)]
    used = [False] * k
    for j in range(k):
        if own[j] <= ALIASED or not a[j][j] > ALIASED * own[j]:
            continue
        used[j] = True
        pivot = a[j]
        for i in range(j + 1, k):
            if a[i][j] == 0:
                continue
            factor = a[i][j] / pivot[j]
            row = a[i]
            for m in range(j, k):
                if pivot[m]:
                    row[m] -= factor * pivot[m]
            c[i] -= factor * c[j]
    b = [0.0] * k
    for j in range(k - 1, -1, -1):
        if used[j]:
            rest = c[j] - sum(a[j][m] * b[m] for m in range(j + 1, k) if used[m])
            b[j] = rest / a[j][j]
    return b


def day_adjusted(images: list[StoreImage]) -> list[tuple[StoreImage, float]]:
    """Fill adjusted for the day: residual plus store effect.

    Least squares of fill on weekday x firm, holiday window, source class and
    store. An image whose weekday or holiday effect cannot be told
    (MIN_EFFECT_STORES, MIN_EFFECT_DAYS) is dropped, never kept unadjusted.
    Effects are measured from the firm's average day, so a firm keeps its
    mean level.
    """
    active = _supported(images)
    images = [im for im, on in zip(images, active) if on]
    firms = {t: n for n, t in enumerate(sorted({im.ticker for im in images}))}
    holidays = 7 * len(firms)
    source = holidays + len(HOLIDAY_WINDOWS)
    k = source + 1
    columns = []
    stores: dict[tuple[str, str], list[int]] = defaultdict(list)
    for i, im in enumerate(images):
        own = [7 * firms[im.ticker] + im.captured.isoweekday() % 7]  # Sunday first
        window = holiday_window(im.captured)
        if window:
            own.append(holidays + HOLIDAY_WINDOWS.index(window))
        if im.source_class == "orthophoto":
            own.append(source)
        columns.append(own)
        stores[(im.ticker, im.store)].append(i)

    # Store effects are taken out by subtracting each store's means.
    a = [[0.0] * k for _ in range(k)]
    c = [0.0] * k
    for rows in stores.values():
        level = _mean(images[i].fill for i in rows)
        counts: Counter[int] = Counter()
        for i in rows:
            counts.update(columns[i])
            for j in columns[i]:
                c[j] += images[i].fill - level
                for m in columns[i]:
                    a[j][m] += 1
        for j, nj in counts.items():
            for m, nm in counts.items():
                a[j][m] -= nj * nm / len(rows)
    b = _solve(a, c)

    effects = [sum(b[j] for j in own) for own in columns]
    per_firm: dict[str, list[float]] = defaultdict(list)
    for im, effect in zip(images, effects):
        per_firm[im.ticker].append(effect)
    usual = {t: _mean(e) for t, e in per_firm.items()}
    return [
        (im, im.fill - effect + usual[im.ticker])
        for im, effect in zip(images, effects)
    ]


def values(images: list[StoreImage], measure: str) -> list[tuple[StoreImage, float]]:
    if measure == "fill":
        return [(im, im.fill) for im in images]
    if measure == "day":
        return day_adjusted(images)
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
    states = {(im.ticker, im.store): im.state for im, _ in valued}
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
            states[(ticker, store)],
        )
        for (ticker, store, q), parts in sorted(per_store.items())
    ]


def firm_quarters(
    changes: list[Change],
    min_pairs: int = MIN_PAIRS,
    weights: str = "capacity",
    region_stores: dict[tuple[str, str], int] | None = None,
) -> list[FirmQuarter]:
    """Step 3: mean change per firm and fiscal quarter.

    `weights`: "capacity" (the primary measure), "equal", or "region": the
    capacity-weighted means of the census regions, weighted by the firm's
    number of stores there (`region_stores`, by ticker and region). The last
    is missing where a region with stores has fewer than 5 pairs. Standard
    error and interval are given for the primary weights only.
    """
    groups: dict[tuple[str, date], list[Change]] = defaultdict(list)
    for c in changes:
        groups[(c.ticker, c.period_end)].append(c)
    out = []
    for (ticker, end), rows in sorted(groups.items()):
        n = len(rows)
        if n < min_pairs:
            out.append(FirmQuarter(ticker, end, n, None, None))
        elif weights == "capacity":
            mean, se = _weighted(rows)
            low, high = bootstrap(rows)
            out.append(FirmQuarter(ticker, end, n, mean, se, low, high))
        elif weights == "equal":
            out.append(FirmQuarter(ticker, end, n, _mean(r.change for r in rows), None))
        elif weights == "region":
            mean = _by_region(ticker, rows, region_stores or {})
            out.append(FirmQuarter(ticker, end, n, mean, None))
        else:
            raise ValueError(f"unknown weights {weights!r}")
    return out


def _weighted(rows: list[Change]) -> tuple[float, float | None]:
    """Capacity-weighted mean and its standard error (ratio estimator, n - 1)."""
    n = len(rows)
    total = sum(r.capacity for r in rows)
    mean = sum(r.capacity * r.change for r in rows) / total
    var = sum((r.capacity * (r.change - mean)) ** 2 for r in rows) / total**2
    return mean, math.sqrt(var * n / (n - 1)) if n > 1 else None


def _by_region(
    ticker: str, rows: list[Change], region_stores: dict[tuple[str, str], int]
) -> float | None:
    weighted = total = 0.0
    for region in REGIONS:
        stores = region_stores.get((ticker, region), 0)
        if stores == 0:
            continue
        own = [r for r in rows if REGION_OF.get(r.state) == region]
        if len(own) < MIN_REGION_PAIRS:
            return None
        weighted += stores * _weighted(own)[0]
        total += stores
    return weighted / total if total else None


def _generator(seed: int):
    """mulberry32, the generator of the app (shared/analysis/random.ts)."""
    mask = 0xFFFFFFFF
    a = seed & mask
    while True:
        a = (a + 0x6D2B79F5) & mask
        t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & mask
        t ^= (t + ((t ^ (t >> 7)) * (t | 61) & mask)) & mask
        yield ((t ^ (t >> 14)) & mask) / 4294967296


def bootstrap(
    rows: list[Change], draws: int = BOOTSTRAP_DRAWS
) -> tuple[float | None, float | None]:
    """95 % interval of the weighted mean, stores drawn with replacement."""
    n = len(rows)
    if n < 2:
        return None, None
    rows = sorted(rows, key=lambda r: r.store)
    weights = [r.capacity for r in rows]
    products = [r.capacity * r.change for r in rows]
    random = _generator(SEED)
    means = []
    for _ in range(draws):
        picks = [int(next(random) * n) for _ in range(n)]
        means.append(sum(products[i] for i in picks) / sum(weights[i] for i in picks))
    means.sort()

    def quantile(share: float) -> float:
        at = share * (draws - 1)
        below = int(at)
        above = min(below + 1, draws - 1)
        return means[below] + (at - below) * (means[above] - means[below])

    return quantile(0.025), quantile(0.975)


def delta_fill(
    images: list[StoreImage],
    calendar: FiscalCalendar,
    measure: str = "fill",
    min_pairs: int = MIN_PAIRS,
    weights: str = "capacity",
    region_stores: dict[tuple[str, str], int] | None = None,
) -> list[FirmQuarter]:
    changes = same_store_changes(values(images, measure), calendar)
    return firm_quarters(changes, min_pairs, weights, region_stores)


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
                    state=row.get("state") or "",
                )
            )
    return out


def read_region_stores(paths: list[Path]) -> dict[tuple[str, str], int]:
    """Stores per ticker and census region; stores without a state are left out."""
    counts: Counter[tuple[str, str]] = Counter()
    for path in paths:
        with path.open(encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                region = REGION_OF.get(row["state"])
                if region:
                    counts[(row["ticker"], region)] += 1
    return dict(counts)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", type=Path, required=True)
    ap.add_argument("--measure", choices=["fill", "day", "scene", "off_lot"], default="fill")
    ap.add_argument("--weights", choices=["capacity", "equal", "region"], default="capacity")
    ap.add_argument(
        "--stores",
        type=Path,
        nargs="+",
        help="store lists with ticker and state, needed for --weights region",
    )
    ap.add_argument(
        "--periods",
        type=Path,
        default=HERE.parent / "outcomes" / "data" / "fiscal_periods.csv",
    )
    ap.add_argument("--out", type=Path, default=Path("firm_quarters.csv"))
    args = ap.parse_args()
    if args.weights == "region" and not args.stores:
        ap.error("--weights region needs --stores")

    images = read_images(args.images)
    rows = delta_fill(
        images,
        FiscalCalendar.read(args.periods),
        args.measure,
        weights=args.weights,
        region_stores=read_region_stores(args.stores or []),
    )
    left_out = len(images) - len(values(images, args.measure))
    # Every measure but the off-lot count is a share of capacity: report in points.
    scale = 1.0 if args.measure == "off_lot" else 100.0
    with args.out.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["ticker", "period_end", "measure", "weights", "pairs", "delta", "se", "low", "high"])
        for r in rows:
            w.writerow(
                [
                    r.ticker,
                    r.period_end.isoformat(),
                    args.measure,
                    args.weights,
                    r.pairs,
                    *(
                        "" if v is None else f"{v * scale:.4f}"
                        for v in (r.delta, r.se, r.low, r.high)
                    ),
                ]
            )
    usable = sum(1 for r in rows if r.delta is not None)
    print(f"{len(rows)} firm-quarters, {usable} with a value; "
          f"{left_out} of {len(images)} images could not be adjusted and are left out")
    return 0


if __name__ == "__main__":
    sys.exit(main())
