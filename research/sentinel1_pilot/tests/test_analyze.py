import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import analyze  # noqa: E402


def row(lot, valid=1.0):
    return {"lot_vv": str(lot), "lot_valid_vv": str(valid)}


class T(unittest.TestCase):
    def test_quantiles_of_the_table(self):
        for df, want in ((1, 12.706), (9, 2.262), (30, 2.042), (1000, 1.962)):
            self.assertAlmostEqual(analyze.t_quantile(0.975, df), want, places=3)

    def test_cdf_is_symmetric(self):
        self.assertAlmostEqual(analyze.t_cdf(1.3, 7) + analyze.t_cdf(-1.3, 7), 1.0)
        self.assertAlmostEqual(analyze.t_cdf(0.0, 4), 0.5)


class Clusters(unittest.TestCase):
    def test_variance_of_the_mean_by_hand(self):
        # residuals 1, 1, -1, -1 in two clusters: sums 2 and -2.
        v, g = analyze.cluster_variance([1, 1, -1, -1], ["a", "a", "b", "b"])
        self.assertEqual(g, 2)
        self.assertAlmostEqual(v, 2 / 1 * (4 + 4) / 16)

    def test_clustering_widens_the_interval_when_a_store_moves_together(self):
        together = [(1.0, "a", "d1"), (1.0, "a", "d2"), (-1.0, "b", "d3"), (-1.0, "b", "d4"),
                    (0.5, "c", "d5"), (0.5, "c", "d6")]
        apart = [(d, f"s{i}", day) for i, (d, _, day) in enumerate(together)]
        self.assertGreater(analyze.estimate(together)["se_db"], analyze.estimate(apart)["se_db"])

    def test_degrees_of_freedom_follow_the_smaller_number_of_clusters(self):
        rows = [(float(i % 3), f"s{i}", f"d{i % 4}") for i in range(12)]
        est = analyze.estimate(rows)
        self.assertEqual((est["stores"], est["dates"], est["df"]), (12, 4, 3))

    def test_too_few_rows_give_nothing(self):
        self.assertIsNone(analyze.estimate([(1.0, "a", "d")]))


class Difference(unittest.TestCase):
    def test_level_in_db_and_the_validity_bar(self):
        self.assertAlmostEqual(analyze.level(row(0.1), "lot", "vv"), -10.0)
        self.assertIsNone(analyze.level(row(0.1, 0.89), "lot", "vv"))
        self.assertIsNone(analyze.level(row("nan"), "lot", "vv"))
        self.assertIsNone(analyze.level({}, "lot", "vv"))

    def test_event_less_the_mean_of_its_valid_references(self):
        passes = {("s", "e", "7"): row(0.05), ("s", "a", "7"): row(0.1),
                  ("s", "b", "7"): row(0.1), ("s", "c", "7"): row(0.2, 0.5)}
        event = {"store": "s", "day": "e", "orbit": "7", "references": "a;b;c;missing"}
        self.assertAlmostEqual(analyze.difference(event, passes, "lot", "vv"),
                               10 * math.log10(0.5))

    def test_one_valid_reference_is_not_enough(self):
        passes = {("s", "e", "7"): row(0.05), ("s", "a", "7"): row(0.1)}
        event = {"store": "s", "day": "e", "orbit": "7", "references": "a;b"}
        self.assertIsNone(analyze.difference(event, passes, "lot", "vv"))


class Verdict(unittest.TestCase):
    EVENT = {"mean_db": -1.0, "low_db": -1.4, "high_db": -0.6}

    def test_passed(self):
        quiet = {"mean_db": 0.1, "low_db": -0.2, "high_db": 0.4}
        small = {"mean_db": -0.3, "low_db": -0.5, "high_db": -0.1}
        self.assertTrue(analyze.verdict(self.EVENT, {"roof": quiet, "morning": small})["passed"])

    def test_a_placebo_as_large_as_the_event_fails_it(self):
        loud = {"mean_db": -0.8, "low_db": -1.1, "high_db": -0.5}
        self.assertFalse(analyze.verdict(self.EVENT, {"roof": loud})["passed"])

    def test_an_interval_that_reaches_zero_fails_it(self):
        weak = {"mean_db": -0.4, "low_db": -0.9, "high_db": 0.1}
        self.assertFalse(analyze.verdict(weak, {})["passed"])


if __name__ == "__main__":
    unittest.main()
