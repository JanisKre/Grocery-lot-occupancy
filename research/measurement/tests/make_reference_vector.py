"""Writes reference_vector.json: constructed store-images and what fill.py makes
of them. The app's own code has to give the same (fill.reference.test.ts).

The images are drawn from a fixed seed and stand for no real store. Run it
again only after a deliberate change of the rules, and read the difference.
"""

import json
import random
import sys
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import fill  # noqa: E402

FIELDS = ["store", "ticker", "captured", "source", "count", "capacity", "lat", "lon", "state"]
# Few stores share an image with another firm here.
MIN_PAIRS = {"fill": 5, "day": 5, "scene": 2}


def draw() -> tuple[list[date], list[list]]:
    rng = random.Random(7)
    ends = [date(2020, 1, 31) + timedelta(days=91 * i) for i in range(10)]
    rows = []
    days = [
        sorted(rng.sample(range(1, 92), 6)) for _ in ends
    ]  # passes per quarter, shared by all stores
    # CCC has too few stores for a weekday effect of its own.
    for f, (ticker, n) in enumerate([("AAA", 16), ("BBB", 14), ("CCC", 4)]):
        for s in range(n):
            usual = rng.uniform(0.3, 0.6)
            capacity = rng.choice([100, 150, 250, 400])
            state = "OH" if s % 2 else "TX"
            for q in range(1, 10):
                for _ in range(2):
                    day = ends[q - 1] + timedelta(days=rng.choice(days[q]))
                    ortho = rng.random() < 0.2
                    level = usual + 0.02 * day.weekday() + rng.gauss(0, 0.05)
                    level += 0.08 * (fill.holiday_window(day) is not None) - 0.05 * ortho
                    rows.append([f"{ticker}{s}", ticker, day.isoformat(),
                                 "orthophoto" if ortho else "satellite",
                                 max(0, round(level * capacity)), capacity,
                                 round(30 + s * 0.5 + f * 0.05, 3), -90.0, state])
    return ends, rows


def store_image(row: list) -> fill.StoreImage:
    r = dict(zip(FIELDS, row))
    day = date.fromisoformat(r["captured"])
    return fill.StoreImage(
        store=r["store"], ticker=r["ticker"], captured=day,
        scene=f"{day}|{r['source']}", source_class=r["source"], outline="o",
        count=r["count"], capacity=r["capacity"], lat=r["lat"], lon=r["lon"],
        state=r["state"])


def expected(ends: list[date], rows: list[list]) -> dict:
    images = [store_image(r) for r in rows]
    calendar = fill.FiscalCalendar({t: ends for t in {im.ticker for im in images}})
    regions: dict[tuple[str, str], int] = {}
    for ticker, _store, state in sorted({(im.ticker, im.store, im.state) for im in images}):
        key = (ticker, fill.REGION_OF[state])
        regions[key] = regions.get(key, 0) + 1
    out = {}
    for measure in ("fill", "day", "scene"):
        valued = {id(im): v for im, v in fill.values(images, measure)}
        quarters = []
        for weights in ("capacity", "equal", "region"):
            quarters.append(fill.delta_fill(images, calendar, measure, MIN_PAIRS[measure], weights, regions))
        out[measure] = {
            "values": [_round(valued.get(id(im))) for im in images],
            "quarters": [
                {"ticker": a.ticker, "end": a.period_end.isoformat(), "pairs": a.pairs,
                 "delta": _round(a.delta), "se": _round(a.se), "low": _round(a.low),
                 "high": _round(a.high), "equal": _round(b.delta), "region": _round(c.delta)}
                for a, b, c in zip(*quarters)
            ],
        }
    return out


def _round(value: float | None) -> float | None:
    return None if value is None else round(value, 9)


def main() -> None:
    ends, rows = draw()
    body = {
        "about": "Constructed data, no real store. Written by make_reference_vector.py.",
        "min_pairs": MIN_PAIRS,
        "ends": [e.isoformat() for e in ends],
        "fields": FIELDS,
        "images": rows,
        "expected": expected(ends, rows),
    }
    text = json.dumps(body, separators=(",", ":"))
    text = text.replace("],[", "],\n[").replace("},{", "},\n{") + "\n"
    (HERE / "reference_vector.json").write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
