"""Events and references of the closing-day check (PROTOCOL.md).

Works on the catalogue alone: which passes are events, which are their
references. No pixel value enters here.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "validation"))

from windows import closed_on  # noqa: E402

CHAIN = "costco"
MAX_DAYS = 30
REFERENCES_PER_SIDE = 2
MIN_REFERENCES = 2

# A pass of a store: (local day, relative orbit). Two products of one pass share it.
Pass = tuple[date, int]


@dataclass(frozen=True)
class Event:
    kind: str  # event | weekend | morning | pseudo
    store: str
    day: date
    orbit: int
    holiday: str  # for a pseudo-event: the holiday of the event it follows
    references: tuple[Pass, ...] = field(default=())


def weekday(day: date) -> bool:
    return day.weekday() < 5


def eligible(day: date) -> bool:
    """An open weekday: Monday to Friday, no closing day, not 1 January."""
    return weekday(day) and closed_on(CHAIN, day) is None and (day.month, day.day) != (1, 1)


def references(day: date, days: list[date]) -> tuple[list[date], list[date]]:
    """The nearest eligible passes before and after `day` (sorted pass days of one orbit)."""
    near = [d for d in days if d != day and eligible(d) and abs((d - day).days) <= MAX_DAYS]
    before = [d for d in near if d < day][-REFERENCES_PER_SIDE:]
    after = [d for d in near if d > day][:REFERENCES_PER_SIDE]
    return before, after


def events(store: str, catalogue: list[tuple[date, str, int]]) -> list[Event]:
    """Events of one store from its passes (local day, orbit state, relative orbit)."""
    by_orbit: dict[tuple[str, int], list[date]] = {}
    for day, state, orbit in catalogue:
        by_orbit.setdefault((state, orbit), []).append(day)
    out: list[Event] = []
    for (state, orbit), all_days in sorted(by_orbit.items()):
        days = sorted(set(all_days))
        for day in days:
            holiday = closed_on(CHAIN, day)
            if holiday is None:
                continue
            if state == "ascending":
                kind = "event" if weekday(day) else "weekend"
            elif state == "descending" and weekday(day):
                kind = "morning"
            else:
                continue
            before, after = references(day, days)
            if len(before) + len(after) >= MIN_REFERENCES:
                out.append(Event(kind, store, day, orbit, holiday,
                                 tuple((d, orbit) for d in before + after)))
            # Pseudo-event: the second eligible pass after an event, with its own references.
            if kind == "event":
                later = [d for d in days if d > day and eligible(d)]
                if len(later) >= 2 and (later[1] - day).days <= 2 * MAX_DAYS:
                    b2, a2 = references(later[1], days)
                    if len(b2) + len(a2) >= MIN_REFERENCES:
                        out.append(Event("pseudo", store, later[1], orbit, holiday,
                                         tuple((d, orbit) for d in b2 + a2)))
    return out


def needed(evts: list[Event]) -> set[Pass]:
    out: set[Pass] = set()
    for e in evts:
        out.add((e.day, e.orbit))
        out.update(e.references)
    return out
