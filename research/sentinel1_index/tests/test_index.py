"""Constructed data only: no network, no pixel."""

import math
import random
import sys
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import index  # noqa: E402
import noise  # noqa: E402
import panel  # noqa: E402
import strike  # noqa: E402
from index import FiscalCalendar, Pass  # noqa: E402

ENDS = [date(2021, 12, 31), date(2022, 3, 31), date(2022, 6, 30), date(2022, 9, 30),
        date(2022, 12, 31), date(2023, 3, 31), date(2023, 6, 30), date(2023, 9, 30)]
CAL = FiscalCalendar({"AAA": ENDS})


def days(first, n, step=12):
    return [first + timedelta(step * k) for k in range(n)]


class Panel(unittest.TestCase):
    def test_holidays_are_left_out(self):
        for d in (date(2024, 11, 28), date(2024, 11, 29), date(2024, 12, 24), date(2024, 12, 25),
                  date(2024, 12, 31), date(2025, 1, 1), date(2024, 7, 4)):
            self.assertTrue(panel.left_out(d), d)
        self.assertFalse(panel.left_out(date(2024, 11, 27)))

    def test_one_orbit_and_direction(self):
        ps = [(d, "ascending", 9) for d in days(date(2024, 2, 1), 3)]
        ps += [(d, "ascending", 5) for d in days(date(2024, 2, 2), 3)]
        ps += [(d, "descending", 1) for d in days(date(2024, 2, 3), 5)]
        got = panel.wanted(ps, "ascending", date(2024, 1, 1), date(2024, 2, 20))
        self.assertEqual(got, [(date(2024, 2, 2), 5), (date(2024, 2, 14), 5)])
        self.assertEqual(len(panel.wanted(ps, "ascending", date(2024, 1, 1), date(2024, 12, 1),
                                          every_orbit=True)), 6)

    def test_order_can_grow_and_neighbours_go(self):
        stores = [{"ticker": "A", "osm_type": "node", "osm_id": str(i), "lat": 40.0 + i / 10,
                   "lon": -100.0} for i in range(20)]
        self.assertEqual(panel.drawn(stores, "A", 5), panel.drawn(stores[::-1], "A", 9)[:5])
        rival = {"ticker": "B", "osm_type": "node", "osm_id": "x", "lat": 40.002, "lon": -100.0}
        left = panel.alone(stores, panel.Near(stores + [rival]))
        self.assertNotIn(stores[0], left)
        self.assertEqual(len(left), 19)


class Index(unittest.TestCase):
    def test_day_types_are_compared_with_themselves(self):
        mon, sat = date(2023, 1, 9), date(2023, 1, 14)
        # Weekends are 5 dB brighter; the mix differs, the true change is 1.
        now = [(mon, 1.0), (mon + timedelta(1), 1.0), (sat, 6.0), (sat + timedelta(1), 6.0)]
        before = [(mon, 0.0), (mon + timedelta(1), 0.0), (mon + timedelta(2), 0.0), (sat, 5.0)]
        self.assertAlmostEqual(index.same_store(now, before)[0], 1.0)

    def test_too_few_passes_give_nothing(self):
        rows = [(d, 0.0) for d in days(date(2023, 1, 9), 3, 1)]
        self.assertIsNone(index.same_store(rows, rows[:2]))
        weekend = [(d, 0.0) for d in days(date(2023, 1, 14), 4, 7)]
        self.assertIsNone(index.same_store(rows, weekend))

    def passes(self, stores, change, shock=None, seed=1):
        rng, out, shocks = random.Random(seed), [], {}
        for s in range(stores):
            for start, add in ((date(2022, 1, 4), 0.0), (date(2023, 1, 4), change)):
                for d in days(start, 7):
                    if shock:
                        add_day = shocks.setdefault(d, rng.gauss(0, shock))
                    else:
                        add_day = 0.0
                    out.append(Pass("AAA", f"s{s}", 7, d,
                                    s / 10 + add + add_day + rng.gauss(0, 0.5), 0.0))
        return out

    def test_recovers_the_change(self):
        rows = index.firm_quarters(index.changes(self.passes(200, -0.4), CAL,
                                                 "lot_minus_roof"), CAL)
        self.assertEqual([(r.period_end, r.stores) for r in rows], [(date(2023, 3, 31), 200)])
        self.assertLess(abs(rows[0].delta + 0.4), 4 * rows[0].se)
        self.assertLess(rows[0].se, 0.05)

    def test_standard_error_covers_shocks_shared_on_a_day(self):
        deltas, ses = [], []
        for seed in range(150):
            r = index.firm_quarters(index.changes(self.passes(30, 0.0, 0.6, seed), CAL, "lot"),
                                    CAL)[0]
            deltas.append(r.delta)
            ses.append(r.se)
        true = math.sqrt(sum(d * d for d in deltas) / len(deltas))
        self.assertAlmostEqual(sum(ses) / len(ses) / true, 1.0, delta=0.25)

    def test_below_30_stores_there_is_no_value(self):
        r = index.firm_quarters(index.changes(self.passes(29, 0.0), CAL, "lot"), CAL)[0]
        self.assertEqual((r.stores, r.delta, r.se), (29, None, None))

    def test_odd_roof_and_holiday_are_dropped(self):
        rows = [Pass("AAA", "s", 7, d, 0.0, 0.0) for d in days(date(2023, 2, 1), 5)]
        rows += [Pass("AAA", "s", 7, date(2023, 4, 20), 0.0, 4.0),
                 Pass("AAA", "s", 7, date(2023, 7, 4), 0.0, 0.0)]
        self.assertEqual(len(index.admitted(rows)), 5)


class Strike(unittest.TestCase):
    def data(self, drop):
        rng, out = random.Random(3), []
        every = [d for d in days(date(2022, 8, 5), 126)]
        for group, n in (("strike", 45), ("control", 35)):
            for s in range(n):
                for d in every:
                    lot = rng.gauss(0, 0.8)
                    if group == "strike" and panel.STRIKE[0] <= d <= panel.STRIKE[1]:
                        lot -= drop
                    out.append(Pass("KR", f"{group}{s}", 1, d, lot, rng.gauss(0, 0.05), group))
        return out

    def test_windows_never_touch_the_strike(self):
        windows = strike.other_windows()
        self.assertGreaterEqual(len(windows), 40)
        self.assertNotIn(panel.STRIKE[0], windows)
        self.assertNotIn(panel.STRIKE[0] + timedelta(360), windows)

    def test_finds_a_drop_and_only_a_drop(self):
        for drop, passed in ((1.0, True), (0.0, False)):
            passes = self.data(drop)
            main, roof = (strike.test(passes, s) for s in ("lot_minus_roof", "roof"))
            self.assertAlmostEqual(main["value_db"], -drop, delta=0.6)
            self.assertEqual(strike.verdict(main, roof)["passed"], passed)


class Noise(unittest.TestCase):
    def test_components_are_recovered(self):
        rng, data = random.Random(5), []
        for g in range(150):
            common = [rng.gauss(0, 0.4) for _ in range(2)]
            legs = [days(date(2023, 1, 3), 4), days(date(2022, 1, 3), 4)]
            date_effect = [{d: rng.gauss(0, 0.5) for d in leg} for leg in legs]
            for s in range(12):
                own = [rng.gauss(0, 0.3) for _ in range(2)]
                # Half the stores are seen on other days, without the shared effect.
                move = timedelta(s % 2)
                now, before = (
                    {d + move: common[i] + own[i] + rng.gauss(0, 0.8)
                     + (date_effect[i][d] if not s % 2 else rng.gauss(0, 0.5))
                     for d in legs[i]} for i in range(2))
                data.append(((g,), f"s{s}", now, before))
        c = noise.components(list(noise.pieces(data).values()))
        self.assertAlmostEqual(c["common"], 0.16, delta=0.05)
        self.assertAlmostEqual(c["store"], 0.09, delta=0.04)
        self.assertAlmostEqual(c["pass"], 0.89, delta=0.08)

    def test_shared_noise_does_not_average_out(self):
        c = {"pass": 1.0, "store": 0.1, "date": 0.0}
        self.assertAlmostEqual(noise.index_se(c, 10**9, 0.01, common=0.02), 0.2)
        self.assertLess(noise.index_se(c, 10**9, 0.01), 1e-4)

    def test_same_day_share_is_a_small_chance(self):
        self.assertTrue(0 < noise.same_day_share() < 1 / noise.PASSES)


if __name__ == "__main__":
    unittest.main()
