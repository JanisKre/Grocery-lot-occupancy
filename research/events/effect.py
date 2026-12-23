"""Does the measured fill move when it must? Calibration on known shocks.

For each event the stores it hits are compared with themselves a year
earlier, and that change with the change of control stores over the same
days:

    effect = mean change of affected stores - mean change of control stores

in points of capacity. A year earlier means within 45 days of the date 364
days before, same outline and source class (as in ../measurement/fill.py);
images that fall into another event of the store are no reference, so a
closed Christmas is never compared with a closed Christmas.

Controls (`control` in data/events.csv):
    other-firms           stores of other firms within 15 km of an affected
                          one, not hit by the event or closed themselves
    same-firm-elsewhere   stores of the affected firms outside the circle

No sales figure, no price: this tests the instrument, never the hypothesis,
and nothing here may be used to choose the detector or a threshold after
outcomes were seen.

    python3 effect.py --images images.csv [--include-unverified]

Input as for ../measurement/fill.py; a column `chain` narrows a strike to its
banner (without it the whole firm in the circle counts as affected).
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
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "measurement"))

from fill import SCENE_RADIUS_KM, StoreImage, km, read_images  # noqa: E402

YEAR = 364
REFERENCE_DAYS = 45


@dataclass(frozen=True)
class Event:
    id: str
    kind: str
    tickers: frozenset[str] | None  # None: every firm
    chain: str
    start: date
    end: date
    centre: SimpleNamespace | None
    radius_km: float
    control: str
    verified: bool

    def inside(self, im: StoreImage) -> bool:
        return self.centre is None or km(self.centre, im) <= self.radius_km

    def firm(self, im: StoreImage, chains: dict[str, str]) -> bool:
        if self.tickers is not None and im.ticker not in self.tickers:
            return False
        return not self.chain or im.store not in chains or chains[im.store] == self.chain

    def hits(self, im: StoreImage, chains: dict[str, str]) -> bool:
        return (
            self.start <= im.captured <= self.end and self.firm(im, chains) and self.inside(im)
        )


@dataclass(frozen=True)
class Effect:
    event: str
    affected: int  # stores with a change
    change: float | None
    controls: int
    control_change: float | None
    effect: float | None  # points of capacity
    se: float | None


def read_events(path: Path = HERE / "data" / "events.csv") -> list[Event]:
    with path.open(encoding="utf-8", newline="") as f:
        return [
            Event(
                r["event_id"], r["kind"],
                None if r["tickers"] == "*" else frozenset(r["tickers"].split("|")),
                r["chain"], date.fromisoformat(r["start"]), date.fromisoformat(r["end"]),
                SimpleNamespace(lat=float(r["lat"]), lon=float(r["lon"])) if r["lat"] else None,
                float(r["radius_km"] or 0), r["control"], r["verified"] == "yes",
            )
            for r in csv.DictReader(f)
        ]


def _mean(xs) -> float:
    xs = list(xs)
    return sum(xs) / len(xs)


def store_changes(
    now: list[StoreImage], by_store: dict[str, list[StoreImage]], disturbed: set[StoreImage]
) -> dict[str, float]:
    """Per store: mean fill now less mean undisturbed fill a year earlier."""
    legs: dict[tuple, list[StoreImage]] = defaultdict(list)
    for im in now:
        legs[(im.store, im.source_class, im.outline)].append(im)
    parts: dict[str, list[float]] = defaultdict(list)
    for (store, source, outline), images in legs.items():
        before = [
            p for p in by_store[store]
            if p.source_class == source and p.outline == outline and p not in disturbed
            and any(abs((im.captured - p.captured).days - YEAR) <= REFERENCE_DAYS for im in images)
        ]
        if before:
            parts[store].append(_mean(i.fill for i in images) - _mean(p.fill for p in before))
    return {s: _mean(v) for s, v in parts.items()}


def event_effect(
    event: Event,
    images: list[StoreImage],
    every_event: list[Event],
    chains: dict[str, str] | None = None,
) -> Effect:
    chains = chains or {}
    by_store: dict[str, list[StoreImage]] = defaultdict(list)
    for im in images:
        by_store[im.store].append(im)
    disturbed = {im for im in images if any(e.hits(im, chains) for e in every_event)}
    in_window = [im for im in images if event.start <= im.captured <= event.end]
    affected = [im for im in in_window if event.hits(im, chains)]
    undisturbed = [im for im in in_window if im not in disturbed]
    if event.control == "other-firms":
        firms = {im.ticker for im in affected}
        controls = [
            im for im in undisturbed
            if im.ticker not in firms and any(km(im, a) <= SCENE_RADIUS_KM for a in affected)
        ]
    elif event.control == "same-firm-elsewhere":
        firms = {im.ticker for im in affected}
        controls = [im for im in undisturbed if im.ticker in firms and not event.inside(im)]
    else:
        raise ValueError(f"unknown control {event.control!r}")
    hit = list(store_changes(affected, by_store, disturbed).values())
    other = list(store_changes(controls, by_store, disturbed).values())
    mean_hit = 100 * _mean(hit) if hit else None
    mean_other = 100 * _mean(other) if other else None
    both = mean_hit is not None and mean_other is not None
    se = None
    if len(hit) > 1 and len(other) > 1:
        se = 100 * math.sqrt(sum(
            sum((v - _mean(g)) ** 2 for v in g) / (len(g) - 1) / len(g) for g in (hit, other)
        ))
    return Effect(event.id, len(hit), mean_hit, len(other), mean_other,
                  mean_hit - mean_other if both else None, se)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--images", type=Path, required=True)
    ap.add_argument("--include-unverified", action="store_true",
                    help="also report events whose date was not read at a source")
    args = ap.parse_args()
    images = read_images(args.images)
    with args.images.open(encoding="utf-8", newline="") as f:
        chains = {r["store"]: r["chain"] for r in csv.DictReader(f) if r.get("chain")}
    events = read_events()
    print("event                              stores  change  controls  change  effect     se")
    show = lambda v: "     –" if v is None else f"{v:6.1f}"  # noqa: E731
    for event in events:
        if not (event.verified or args.include_unverified):
            continue
        # An unverified day still disqualifies an image as a reference.
        r = event_effect(event, images, events, chains)
        if r.affected or r.controls:
            print(f"{r.event:34} {r.affected:6}  {show(r.change)}  {r.controls:8}  "
                  f"{show(r.control_change)}  {show(r.effect)} {show(r.se)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
