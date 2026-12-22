import sys
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import design  # noqa: E402

LABOR_DAY = date(2024, 9, 2)  # a Monday


def every(days: int, start: date, n: int, state="ascending", orbit=7):
    return [(start + timedelta(days * k), state, orbit) for k in range(n)]


class Eligible(unittest.TestCase):
    def test_open_weekdays_only(self):
        self.assertTrue(design.eligible(date(2024, 9, 3)))  # Tuesday
        self.assertFalse(design.eligible(date(2024, 9, 7)))  # Saturday
        self.assertFalse(design.eligible(LABOR_DAY))
        self.assertFalse(design.eligible(date(2025, 1, 1)))  # closed, though not an event


class Events(unittest.TestCase):
    def test_a_weekday_closing_day_with_two_references_on_each_side(self):
        # A 12-day cycle through Labor Day 2024.
        cat = every(12, LABOR_DAY - timedelta(48), 9)
        evts = [e for e in design.events("s", cat) if e.kind == "event"]
        self.assertEqual(len(evts), 1)
        e = evts[0]
        self.assertEqual((e.day, e.holiday, e.orbit), (LABOR_DAY, "Labor Day", 7))
        # 12 and 24 days before are a Wednesday and a Friday; 12 days after is a
        # Saturday and is skipped, so the second reference after is 36 days on,
        # which is too far: one reference after.
        days = [d for d, _ in e.references]
        self.assertEqual(days, [LABOR_DAY - timedelta(24), LABOR_DAY - timedelta(12),
                                LABOR_DAY + timedelta(24)])

    def test_references_stay_in_the_same_orbit(self):
        cat = every(12, LABOR_DAY - timedelta(48), 9) + \
            every(12, LABOR_DAY - timedelta(47), 9, orbit=8)
        e = next(e for e in design.events("s", cat) if e.kind == "event")
        self.assertTrue(all(orbit == 7 for _, orbit in e.references))

    def test_easter_is_a_weekend_event(self):
        easter = date(2024, 3, 31)
        kinds = {e.kind for e in design.events("s", every(6, easter - timedelta(24), 9))}
        self.assertIn("weekend", kinds)
        self.assertNotIn("event", kinds)

    def test_a_descending_pass_is_a_morning_event(self):
        cat = every(6, LABOR_DAY - timedelta(24), 9, state="descending")
        self.assertEqual({e.kind for e in design.events("s", cat)}, {"morning"})

    def test_too_few_references_give_no_event(self):
        cat = [(LABOR_DAY, "ascending", 7), (LABOR_DAY + timedelta(1), "ascending", 7)]
        self.assertEqual([e for e in design.events("s", cat) if e.kind == "event"], [])

    def test_the_pseudo_event_is_the_second_open_weekday_pass_after(self):
        cat = every(6, LABOR_DAY - timedelta(24), 12)
        evts = design.events("s", cat)
        pseudo = next(e for e in evts if e.kind == "pseudo")
        # after Labor Day: +6 Sunday (skipped), +12 Saturday (skipped), +18 Friday, +24 Thursday
        self.assertEqual(pseudo.day, LABOR_DAY + timedelta(24))
        self.assertNotIn(LABOR_DAY, [d for d, _ in pseudo.references])
        self.assertIn(LABOR_DAY + timedelta(18), [d for d, _ in pseudo.references])

    def test_needed_passes_are_events_and_references(self):
        cat = every(12, LABOR_DAY - timedelta(48), 9)
        evts = [e for e in design.events("s", cat) if e.kind == "event"]
        self.assertEqual(len(design.needed(evts)), 4)


if __name__ == "__main__":
    unittest.main()
