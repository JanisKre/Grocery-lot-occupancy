import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build_events import closing_days, landfalls, on_us_mainland  # noqa: E402
from effect import event_effect, read_events  # noqa: E402
from fill import StoreImage  # noqa: E402

TRACK = """AL092021, IDA, 40,
20210827, 1800, L, HU, 21.5N, 82.6W, 100, 987,
20210829, 1655, L, HU, 29.1N, 90.2W, 130, 931,
AL132020, LAURA, 40,
20200827, 0600, L, HU, 29.8N, 93.3W, 130, 939,
20200827, 0700,  , HU, 30.0N, 93.3W, 140, 939,
AL142024, MILTON, 40,
20241010, 0030, L, HU, 27.4N, 82.6W, 100, 958,
AL062018, FLORENCE, 40,
20180914, 1115, L, HU, 34.2N, 77.8W, 80, 956,
"""


def image(store, ticker, day, count, lat=39.74, lon=-104.99, outline="o", source="satellite"):
    return StoreImage(store, ticker, date.fromisoformat(day), day, source, outline,
                      count, 100, lat, lon)


class Table(unittest.TestCase):
    def test_landfalls_by_rule(self):
        got = {s["name"]: s for s in landfalls(TRACK)}
        self.assertEqual(set(got), {"Ida", "Laura", "Milton"})  # Florence is below category 3
        self.assertEqual(got["Ida"]["wind"], 130)  # not Cuba
        self.assertEqual(got["Milton"]["day"], date(2024, 10, 9))  # evening before, local time

    def test_box(self):
        self.assertTrue(on_us_mainland(24.7, -81.5))  # Florida Keys
        self.assertFalse(on_us_mainland(22.4, -83.2))  # Cuba
        self.assertFalse(on_us_mainland(26.5, -77.0))  # Bahamas
        self.assertFalse(on_us_mainland(25.0, -97.5))  # Mexico

    def test_closing_days(self):
        rows = {(r["tickers"], r["start"]): r for r in closing_days()}
        self.assertIn(("WMT", "2020-11-26"), rows)
        self.assertNotIn(("WMT", "2019-11-28"), rows)
        self.assertNotIn(("COST", "2020-01-01"), rows)
        for r in rows.values():
            self.assertEqual(r["verified"] == "yes", bool(r["source"]), r["event_id"])

    def test_committed_table(self):
        events = read_events()
        self.assertEqual(len({e.id for e in events}), len(events))
        self.assertTrue(all(e.start <= e.end for e in events))
        self.assertEqual(sum(e.kind == "hurricane" for e in events), 10)


class Calibration(unittest.TestCase):
    def setUp(self):
        self.events = read_events()
        self.by_id = {e.id: e for e in self.events}

    def test_strike_against_year_earlier_and_other_firms(self):
        images = []
        for i in range(3):
            images += [
                image(f"k{i}", "KR", "2021-01-20", 50), image(f"k{i}", "KR", "2022-01-15", 20 + i),
                image(f"w{i}", "WMT", "2021-01-20", 40), image(f"w{i}", "WMT", "2022-01-15", 45),
            ]
        got = event_effect(self.by_id["strike-king-soopers-2022"], images, self.events)
        self.assertEqual((got.affected, got.controls), (3, 3))
        self.assertAlmostEqual(got.change, -29)
        self.assertAlmostEqual(got.control_change, 5)
        self.assertAlmostEqual(got.effect, -34)
        self.assertAlmostEqual(got.se, (1 / 3) ** 0.5)

    def test_banner_and_circle(self):
        event = self.by_id["strike-king-soopers-2022"]
        images = [
            image("city", "KR", "2021-01-20", 50), image("city", "KR", "2022-01-15", 20),
            image("far", "KR", "2021-01-20", 50, lat=38.0), image("far", "KR", "2022-01-15", 20, lat=38.0),
        ]
        self.assertEqual(event_effect(event, images, self.events).affected, 1)
        self.assertEqual(event_effect(event, images, self.events, {"city": "City Market"}).affected, 0)

    def test_a_closed_day_is_no_reference_for_a_closed_day(self):
        images = [image("c", "COST", "2020-12-25", 1), image("c", "COST", "2021-12-25", 2)]
        event = self.by_id["closed-COST-2021-12-25"]
        self.assertEqual(event_effect(event, images, self.events).affected, 0)
        images.append(image("c", "COST", "2020-12-18", 61))
        got = event_effect(event, images, self.events)
        self.assertAlmostEqual(got.change, -59)
        self.assertIsNone(got.effect)  # no control store

    def test_outline_and_source_class_must_match(self):
        event = self.by_id["closed-COST-2021-12-25"]
        for other in ({"outline": "x"}, {"source": "orthophoto"}):
            images = [image("c", "COST", "2020-12-18", 61, **other), image("c", "COST", "2021-12-25", 2)]
            self.assertEqual(event_effect(event, images, self.events).affected, 0)

    def test_hurricane_controls_are_the_same_firm_elsewhere(self):
        event = self.by_id["hurricane-ian-2022"]
        images = []
        for store, lat, now in (("hit", 26.6, 5), ("away", 40.0, 52)):
            images += [image(store, "WMT", "2021-09-30", 50, lat=lat, lon=-82.0),
                       image(store, "WMT", "2022-09-29", now, lat=lat, lon=-82.0)]
        got = event_effect(event, images, self.events)
        self.assertAlmostEqual(got.effect, -47)
        self.assertIsNone(got.se)


if __name__ == "__main__":
    unittest.main()
