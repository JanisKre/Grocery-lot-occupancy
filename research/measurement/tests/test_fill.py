import math
import sys
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fill import (  # noqa: E402
    FiscalCalendar,
    StoreImage,
    delta_fill,
    firm_quarters,
    same_store_changes,
    scene_adjusted,
    values,
)

# Quarter ends 91 days apart; index 4 ends one year (364 days) after index 0.
ENDS = [date(2020, 1, 31) + timedelta(days=91 * i) for i in range(10)]
CAL = FiscalCalendar({"AAA": ENDS, "BBB": ENDS})


def image(store="s1", ticker="AAA", day=None, quarter=5, count=50.0, capacity=100.0,
          source="satellite", outline="o1", scene=None, lat=40.0, lon=-100.0, off=None):
    day = day or ENDS[quarter] - timedelta(days=10)
    return StoreImage(store, ticker, day, scene or f"{day}|maxar", source, outline,
                      count, capacity, lat, lon, off)


class Calendar(unittest.TestCase):
    def test_end_day_belongs_to_its_quarter_and_the_next_day_to_the_next(self):
        self.assertEqual(CAL.quarter("AAA", ENDS[3]), 3)
        self.assertEqual(CAL.quarter("AAA", ENDS[3] + timedelta(days=1)), 4)

    def test_no_quarter_before_the_first_end_or_after_the_last(self):
        self.assertIsNone(CAL.quarter("AAA", ENDS[0]))
        self.assertIsNone(CAL.quarter("AAA", ENDS[-1] + timedelta(days=1)))
        self.assertIsNone(CAL.quarter("ZZZ", ENDS[3]))

    def test_a_missing_quarter_end_gives_no_quarter_and_no_pair(self):
        gap = FiscalCalendar({"AAA": ENDS[:3] + ENDS[4:]})
        self.assertIsNone(gap.quarter("AAA", ENDS[3]))  # 182-day "quarter"
        self.assertIsNone(gap.year_earlier("AAA", 5))  # spans five quarters

    def test_a_53_week_year_still_pairs(self):
        ends = [date(2020, 1, 31) + timedelta(days=d) for d in (0, 91, 182, 273, 371, 462)]
        self.assertEqual(FiscalCalendar({"AAA": ends}).year_earlier("AAA", 5), 1)


class Changes(unittest.TestCase):
    def test_change_is_this_quarter_minus_four_quarters_earlier(self):
        rows = same_store_changes(
            values([image(quarter=5, count=50), image(quarter=1, count=40)], "fill"), CAL
        )
        self.assertEqual(len(rows), 1)
        self.assertAlmostEqual(rows[0].change, 0.10)
        self.assertEqual(rows[0].period_end, ENDS[5])

    def test_images_of_a_quarter_are_averaged_first(self):
        ims = [image(quarter=5, count=60), image(quarter=5, count=40, day=ENDS[5]),
               image(quarter=1, count=40)]
        self.assertAlmostEqual(same_store_changes(values(ims, "fill"), CAL)[0].change, 0.10)

    def test_no_pair_across_source_classes_or_outlines(self):
        a = [image(quarter=5), image(quarter=1, source="orthophoto")]
        b = [image(quarter=5), image(quarter=1, outline="o0")]
        self.assertEqual(same_store_changes(values(a, "fill"), CAL), [])
        self.assertEqual(same_store_changes(values(b, "fill"), CAL), [])

    def test_no_pair_with_the_previous_quarter(self):
        ims = [image(quarter=5), image(quarter=4)]
        self.assertEqual(same_store_changes(values(ims, "fill"), CAL), [])

    def test_pairs_in_both_source_classes_count_once(self):
        ims = [image(quarter=5, count=50), image(quarter=1, count=40),
               image(quarter=5, count=70, source="orthophoto"),
               image(quarter=1, count=40, source="orthophoto")]
        rows = same_store_changes(values(ims, "fill"), CAL)
        self.assertEqual(len(rows), 1)
        self.assertAlmostEqual(rows[0].change, 0.20)


class Firm(unittest.TestCase):
    def pairs(self, n, change=0.10, capacity=100.0, first=0):
        out = []
        for i in range(first, first + n):
            out += [image(store=f"s{i}", quarter=5, count=(0.4 + change) * capacity, capacity=capacity),
                    image(store=f"s{i}", quarter=1, count=0.4 * capacity, capacity=capacity)]
        return out

    def test_missing_below_30_pairs(self):
        (q,) = delta_fill(self.pairs(29), CAL)
        self.assertEqual((q.pairs, q.delta, q.se), (29, None, None))
        (q,) = delta_fill(self.pairs(30), CAL)
        self.assertEqual(q.pairs, 30)
        self.assertAlmostEqual(q.delta, 0.10)
        self.assertAlmostEqual(q.se, 0.0)

    def test_mean_is_weighted_by_capacity(self):
        ims = self.pairs(15, change=0.10, capacity=300.0) + self.pairs(
            15, change=-0.10, capacity=100.0, first=15)
        (q,) = delta_fill(ims, CAL)
        self.assertAlmostEqual(q.delta, 0.05)

    def test_standard_error_of_equal_weights_is_the_usual_one(self):
        ims = self.pairs(15, change=0.10) + self.pairs(15, change=-0.10, first=15)
        (q,) = delta_fill(ims, CAL)
        sd = math.sqrt(30 * 0.01 / 29)
        self.assertAlmostEqual(q.se, sd / math.sqrt(30))

    def test_firms_are_kept_apart(self):
        ims = self.pairs(30) + [im.__class__(**{**im.__dict__, "ticker": "BBB", "store": "b" + im.store})
                                for im in self.pairs(30, change=-0.05)]
        got = {q.ticker: q.delta for q in delta_fill(ims, CAL)}
        self.assertAlmostEqual(got["AAA"], 0.10)
        self.assertAlmostEqual(got["BBB"], -0.05)

    def test_empty_input(self):
        self.assertEqual(firm_quarters([]), [])


class Scene(unittest.TestCase):
    def test_a_shift_common_to_the_scene_cancels(self):
        day = ENDS[5] - timedelta(days=10)
        for shift in (0.0, 0.2):  # e.g. a snow day that empties every lot
            a = image(ticker="AAA", day=day, count=(0.5 + shift) * 100)
            b = image(store="t1", ticker="BBB", day=day, count=(0.3 + shift) * 100, lat=40.05)
            got = dict((im.ticker, v) for im, v in scene_adjusted([a, b]))
            self.assertAlmostEqual(got["AAA"], 0.2)
            self.assertAlmostEqual(got["BBB"], -0.2)

    def test_only_other_firms_in_the_same_scene_within_the_radius_are_peers(self):
        day = ENDS[5] - timedelta(days=10)
        a = image(day=day)
        same_firm = image(store="s2", day=day, lat=40.01)
        far = image(store="t1", ticker="BBB", day=day, lat=40.2)  # about 22 km
        other_scene = image(store="t2", ticker="BBB", day=day, scene="x|airbus", lat=40.01)
        self.assertEqual(scene_adjusted([a, same_firm, far, other_scene]), [])
        near = image(store="t3", ticker="BBB", day=day, count=30, lat=40.1)  # about 11 km
        got = scene_adjusted([a, near])
        self.assertEqual(len(got), 2)

    def test_scene_measure_feeds_the_same_aggregation(self):
        ims = []
        for q, (a, b) in {5: (60, 40), 1: (50, 50)}.items():
            day = ENDS[q] - timedelta(days=10)
            for i in range(30):
                lat = 30.0 + i  # 30 separate towns
                ims.append(image(store=f"a{i}", ticker="AAA", day=day, count=a, lat=lat))
                ims.append(image(store=f"b{i}", ticker="BBB", day=day, count=b, lat=lat + 0.01))
        got = {q.ticker: q.delta for q in delta_fill(ims, CAL, "scene")}
        self.assertAlmostEqual(got["AAA"], 0.20)
        self.assertAlmostEqual(got["BBB"], -0.20)


class OffLot(unittest.TestCase):
    def test_images_without_an_off_lot_count_are_left_out(self):
        ims = [image(quarter=5, off=12.0), image(quarter=1, off=10.0), image(store="s2", quarter=5)]
        rows = same_store_changes(values(ims, "off_lot"), CAL)
        self.assertEqual(len(rows), 1)
        self.assertAlmostEqual(rows[0].change, 2.0)


if __name__ == "__main__":
    unittest.main()
