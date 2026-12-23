import json
import random
import sys
import unittest
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import make_reference_vector as reference  # noqa: E402
from fill import (  # noqa: E402
    Change,
    StoreImage,
    bootstrap,
    day_adjusted,
    firm_quarters,
    holiday_window,
)


def panel(stores=12, images=20, ticker="AAA", noise=0.0, seed=1, effect=True):
    """Stores at their own level plus known weekday, holiday and source effects."""
    rng = random.Random(seed)
    out = []
    for s in range(stores):
        for _ in range(images):
            day = date(2021, 1, 1) + timedelta(days=rng.randrange(1000))
            ortho = rng.random() < 0.3
            level = 0.3 + 0.01 * s + rng.gauss(0, noise)
            if effect:
                level += 0.03 * day.weekday() - 0.07 * ortho
                level += 0.1 if holiday_window(day) == "before-christmas" else 0
            out.append(StoreImage(f"{ticker}{s}", ticker, day, str(day),
                                  "orthophoto" if ortho else "satellite", "o",
                                  level * 100, 100.0, 40.0, -90.0))
    return out


class Holidays(unittest.TestCase):
    def test_windows(self):
        for day, name in {
            "2024-03-28": "easter", "2024-04-01": "easter", "2024-04-02": None,
            "2024-05-24": "memorial-day", "2024-05-27": "memorial-day", "2024-05-28": None,
            "2024-07-02": "independence-day", "2024-07-06": None,
            "2024-08-30": "labor-day", "2024-09-02": "labor-day",
            "2024-11-23": "before-thanksgiving", "2024-11-27": "before-thanksgiving",
            "2024-11-28": "thanksgiving", "2024-12-01": "thanksgiving", "2024-12-02": None,
            "2024-12-18": "before-christmas", "2024-12-25": "christmas-day",
            "2024-12-26": "after-christmas", "2025-01-01": "after-christmas",
            "2025-01-02": None,
        }.items():
            self.assertEqual(holiday_window(date.fromisoformat(day)), name, day)


class DayAdjusted(unittest.TestCase):
    def test_known_effects_are_taken_out_exactly(self):
        got = defaultdict(list)
        for im, value in day_adjusted(panel(stores=40, images=25)):
            got[im.store].append(value)
        self.assertEqual(len(got), 40)
        for values in got.values():
            self.assertAlmostEqual(min(values), max(values), places=9)

    def test_a_firm_keeps_its_mean_level(self):
        rows = day_adjusted(panel(noise=0.05))
        self.assertAlmostEqual(sum(v for _, v in rows), sum(im.fill for im, _ in rows))

    def test_what_is_left_has_no_weekday_pattern_within_stores(self):
        rows = day_adjusted(panel(noise=0.05))
        level = defaultdict(list)
        for im, v in rows:
            level[im.store].append(v)
        left = defaultdict(float)
        for im, v in rows:
            left[im.captured.weekday()] += v - sum(level[im.store]) / len(level[im.store])
        for total in left.values():
            self.assertAlmostEqual(total, 0, places=9)

    def test_too_few_stores_give_no_value(self):
        self.assertEqual(day_adjusted(panel(stores=9)), [])

    def test_too_few_days_give_no_value(self):
        # Two passes over 30 stores: "Tuesday" cannot be told from that one day.
        days = [date(2023, 3, 7), date(2024, 3, 6)]
        ims = [StoreImage(f"s{s}", "AAA", d, str(d), "satellite", "o", 50, 100, 40, -90)
               for s in range(30) for d in days]
        self.assertEqual(day_adjusted(ims), [])

    def test_a_firm_seen_on_one_weekday_only_needs_no_effect(self):
        days = [date(2023, 3, 7) + timedelta(days=364 * k) for k in range(2)]
        ims = [StoreImage("s", "AAA", d, str(d), "satellite", "o", 40 + 5 * k, 100, 40, -90)
               for k, d in enumerate(days)]
        self.assertEqual([round(v, 9) for _, v in day_adjusted(ims)], [0.4, 0.45])

    def test_an_unknown_holiday_drops_its_images_only(self):
        ims = panel(stores=12, images=30)
        odd = StoreImage("AAA0", "AAA", date(2021, 12, 25), "x", "satellite", "o", 1, 100, 40, -90)
        kept = {id(im) for im, _ in day_adjusted(ims + [odd])}
        self.assertNotIn(id(odd), kept)
        self.assertGreater(len(kept), 200)


class Robust(unittest.TestCase):
    def changes(self, n, change, state, capacity=100.0, first=0):
        return [Change("AAA", date(2024, 3, 31), f"{state}{first + i}", change, capacity, state)
                for i in range(n)]

    def test_equal_weights(self):
        rows = self.changes(15, 0.1, "OH", 300) + self.changes(15, -0.1, "TX", 100)
        self.assertAlmostEqual(firm_quarters(rows, weights="equal")[0].delta, 0.0)
        self.assertAlmostEqual(firm_quarters(rows)[0].delta, 0.05)

    def test_regions_count_by_their_stores(self):
        rows = self.changes(25, 0.1, "OH") + self.changes(5, -0.1, "TX")
        stores = {("AAA", "midwest"): 50, ("AAA", "south"): 150}
        (q,) = firm_quarters(rows, weights="region", region_stores=stores)
        self.assertAlmostEqual(q.delta, -0.05)
        stores[("AAA", "west")] = 1  # stores there, no pair
        (q,) = firm_quarters(rows, weights="region", region_stores=stores)
        self.assertIsNone(q.delta)

    def test_bootstrap_is_fixed_and_holds_the_mean(self):
        rows = self.changes(20, 0.1, "OH") + self.changes(20, 0.0, "TX")
        low, high = bootstrap(rows)
        self.assertEqual((low, high), bootstrap(list(reversed(rows))))
        self.assertTrue(0.03 < low < 0.05 < high < 0.07)


class Reference(unittest.TestCase):
    def test_vector_is_what_the_code_gives(self):
        body = json.loads((HERE / "reference_vector.json").read_text(encoding="utf-8"))
        ends, rows = reference.draw()
        self.assertEqual(body["images"], rows)
        self.assertEqual(body["ends"], [e.isoformat() for e in ends])
        self.assertEqual(body["expected"], reference.expected(ends, rows))


if __name__ == "__main__":
    unittest.main()
