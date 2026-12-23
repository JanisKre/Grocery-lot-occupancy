import math
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from regress import Absorber, Regression, Row, dot, permutation_placebo, without_singletons  # noqa: E402
from simulate import panel, simulate  # noqa: E402
from stats import beta_inc, holm, t_quantile, t_two_sided_p  # noqa: E402


class Stats(unittest.TestCase):
    def test_t_distribution_against_tables(self):
        self.assertAlmostEqual(t_quantile(0.975, 10), 2.228139, 5)
        self.assertAlmostEqual(t_quantile(0.975, 1), 12.706205, 4)
        self.assertAlmostEqual(t_quantile(0.80, 24), 0.856855, 5)
        self.assertAlmostEqual(t_two_sided_p(2.0, 2), 0.183503, 5)
        self.assertAlmostEqual(beta_inc(2, 3, 0.4), 0.5248, 10)

    def test_holm(self):
        got = holm({"a": 0.01, "b": 0.04, "c": 0.03, "d": 0.005})
        for name, want in {"d": 0.02, "a": 0.03, "c": 0.06, "b": 0.06}.items():
            self.assertAlmostEqual(got[name], want)


class HandCase(unittest.TestCase):
    """Two quarters, three firms, cell effects only.

    q1: x 1, 2, 3 and y 1, 3, 2; q2: x 0, 0, 3 and y 0, 3, 3.
    Demeaned x: -1, 0, 1 | -1, -1, 2; y: -1, 1, 0 | -2, 1, 1.
    Sxx = 8, Sxy = 1 + 3 = 4, beta = 1/2.
    """

    ROWS = [
        Row("A", "q1", "q1", 1, 1), Row("B", "q1", "q1", 2, 3), Row("C", "q1", "q1", 3, 2),
        Row("A", "q2", "q2", 0, 0), Row("B", "q2", "q2", 0, 3), Row("C", "q2", "q2", 3, 3),
    ]

    def test_beta_and_errors(self):
        reg = Regression(self.ROWS, firm_effect=False)
        self.assertAlmostEqual(reg.sxx, 8)
        self.assertAlmostEqual(reg.beta, 0.5)
        # Residuals -.5, 1, -.5 | -1.5, 1.5, 0; scores by firm A .5+1.5,
        # B 0-1.5, C -.5+0; by quarter 0 and 0; firm x quarter singly.
        for got, want in zip(reg.scores, (2.0, -1.5, -0.5)):
            self.assertAlmostEqual(got, want)
        by_firm, two_way = reg.variances()
        # G/(G-1) * (n-1)/(n - 2 cells - 1) * 6.5 / 64
        self.assertAlmostEqual(by_firm, 1.5 * 5 / 3 * 6.5 / 64)
        # Quarter part 0 and intersection above 0: the one-way error stays.
        self.assertAlmostEqual(two_way, by_firm)

    def test_bootstrap_equals_the_direct_calculation(self):
        rng = random.Random(5)
        rows = panel(rng, 12, 0.3, True)
        reg = Regression(rows, True)
        boot = reg.bootstrap(draws=40, seed=7)
        null = 0.2
        # The same draws by brute force: build y*, estimate, cluster.
        weights = random.Random(7)
        restricted = [y - null * x for x, y in zip(reg.x, reg.y)]
        observed = reg.sxx * abs(reg.beta - null) / math.sqrt(dot(reg.scores, reg.scores))
        extreme = 0
        for _ in range(40):
            w = weights.choices((-1.0, 1.0), k=len(reg.slices))
            star = restricted[:]
            for g, (a, b) in zip(w, reg.slices):
                star[a:b] = [g * v for v in star[a:b]]
            star = reg.absorber.residual(star)
            beta = dot(reg.x, star) / reg.sxx
            error = [v - beta * x for v, x in zip(star, reg.x)]
            meat = sum(dot(reg.x[a:b], error[a:b]) ** 2 for a, b in reg.slices)
            extreme += abs(beta) * reg.sxx / math.sqrt(meat) >= observed * (1 - 1e-9)
        self.assertAlmostEqual(boot.p_value(null), (1 + extreme) / 41)

    def test_interval_edges_are_where_the_test_starts_to_reject(self):
        reg = Regression(panel(random.Random(3), 15, 0.3, True), True)
        boot = reg.bootstrap(draws=999)
        low, high = boot.interval(0.90)
        self.assertLess(low, reg.beta)
        self.assertGreater(high, reg.beta)
        for edge, out in ((low, -1e-6), (high, 1e-6)):
            self.assertGreater(boot.p_value(edge - out), 0.10)
            self.assertLessEqual(boot.p_value(edge + out), 0.10)


class Effects(unittest.TestCase):
    def test_residuals_are_orthogonal_to_every_effect(self):
        rows = without_singletons(panel(random.Random(1), 10, 0, True, 0.5), True)
        a = Absorber([r.cell for r in rows], [r.firm for r in rows])
        z = a.residual([r.y for r in rows])
        for key in ("cell", "firm"):
            sums: dict[str, float] = {}
            for r, v in zip(rows, z):
                sums[getattr(r, key)] = sums.get(getattr(r, key), 0) + v
            self.assertLess(max(map(abs, sums.values())), 1e-9)

    def test_rank_with_unconnected_groups(self):
        # Two groups of firms that never share a cell: 4 cells + (2-1) + (2-1).
        rows = [(c, f) for c, fs in (("a", "12"), ("b", "12"), ("c", "34"), ("d", "34")) for f in fs]
        a = Absorber([c for c, _ in rows], [f for _, f in rows])
        self.assertEqual(a.rank, 6)

    def test_singletons_are_dropped_until_none_is_left(self):
        rows = [Row("A", "1", "1", 0, 0), Row("B", "1", "1", 1, 1), Row("A", "2", "2", 1, 0)]
        self.assertEqual(len(without_singletons(rows, False)), 2)
        self.assertEqual(without_singletons(rows, True), [])

    def test_no_variation_is_an_error_not_a_number(self):
        rows = [Row(f, q, q, 1.0, i) for i, (f, q) in enumerate((f, q) for q in "12" for f in "ABC")]
        with self.assertRaises(ValueError):
            Regression(rows, False)


class Behaviour(unittest.TestCase):
    def test_deterministic(self):
        reg = Regression(panel(random.Random(2), 13, 0.1, True), True)
        self.assertEqual(reg.bootstrap(99).p_value(), reg.bootstrap(99).p_value())
        self.assertEqual(permutation_placebo(reg, 50), permutation_placebo(reg, 50))

    def test_size_coverage_and_power_in_a_small_simulation(self):
        # Wide bounds for 60 replications; `simulate.py --full` measures.
        got = simulate(60, draws=199)
        for design, r in got.items():
            self.assertGreaterEqual(r["covered"], 0.75, design)
            if design.startswith("null"):
                self.assertLessEqual(r["bootstrap"], 0.17, design)
                self.assertLessEqual(r["permutation"], 0.17, design)
            else:
                self.assertGreaterEqual(r["bootstrap"], 0.6, design)


if __name__ == "__main__":
    unittest.main()
