import csv
import json
import random
import subprocess
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))

from panel import Delta, calendar_quarter, read_fill, read_outcomes, segments_of  # noqa: E402
from power import detectable  # noqa: E402
from study import build_rows, confirm, run  # noqa: E402
from freeze import NotFrozen  # noqa: E402

FROZEN = "## Freeze and amendments\n\n| Date | Commit |\n| --- | --- |\n| 2027-01-05 | `{}` |\n"
SEGMENTS = ("food_consumables", "apparel_department", "home_hardlines")


def quarter_ends() -> list[date]:
    out = []
    for year in range(2016, 2027):
        out += [date(year, 3, 31), date(year, 6, 30), date(year, 9, 30), date(year, 12, 31)]
    return out


def world(beta: float, firms: int = 24, seed: int = 1):
    """Invented firms EX00…; every outcome is beta x the change in fill + noise."""
    rng = random.Random(seed)
    facts = {
        f"EX{i:02}": {"ticker": f"EX{i:02}", "segment": SEGMENTS[i % 3], "grocery": "no"}
        for i in range(firms)
    }
    fill, off, quarter = {}, {}, {}
    outcomes = {k: {} for k in ("y1", "y2", "y3", "y4", "y4_placebo")}
    ends = quarter_ends()
    for t in facts:
        for before, end in zip(ends[3:], ends[4:]):
            if end > date(2026, 9, 30):
                continue
            k = (t, end)
            x = rng.gauss(0, 3)
            fill[k] = Delta(x, 0.8, 40)
            off[k] = Delta(rng.gauss(0, 3), 0.8, 40)
            quarter[k] = calendar_quarter(before, end)
            for name in outcomes:
                b = 0.0 if name == "y4_placebo" else beta
                outcomes[name][k] = b * x + rng.gauss(0, 2)
    return facts, fill, off, quarter, outcomes


class Guards(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "outcomes.csv"
        self.spec = Path(self.dir.name) / "SPEC.md"
        self.spec.write_text(FROZEN.format("–"), encoding="utf-8")

    def tearDown(self):
        self.dir.cleanup()

    def write(self, *rows: str) -> None:
        self.path.write_text("ticker,period_end,measure,value\n" + "\n".join(rows) + "\n")

    def test_real_firms_are_refused_until_the_freeze(self):
        # An invented value: the point is that it is never parsed.
        self.write("WMT,2019-04-30,comparable_sales,not-read")
        with self.assertRaises(NotFrozen):
            read_outcomes([self.path], specification=self.spec)
        self.spec.write_text(FROZEN.format("ab12cd34"), encoding="utf-8")
        with self.assertRaises(ValueError):  # now it is parsed
            read_outcomes([self.path], specification=self.spec)

    def test_held_out_values_are_not_even_parsed(self):
        self.write("EX1,2024-12-31,comparable_sales,1.5", "EX1,2025-03-31,comparable_sales,secret")
        got = read_outcomes([self.path], specification=self.spec)
        self.assertEqual(got.values["y2"], {("EX1", date(2024, 12, 31)): 1.5})
        self.assertEqual(got.held_out_withheld, 1)
        with self.assertRaises(ValueError):
            read_outcomes([self.path], held_out=True, specification=self.spec)

    def test_duplicates_and_unknown_measures(self):
        self.write(*["EX1,2024-12-31,comparable_sales,1.5"] * 2)
        with self.assertRaises(ValueError):
            read_outcomes([self.path], specification=self.spec)
        self.write("EX1,2024-12-31,profit,1.5")
        with self.assertRaises(ValueError):
            read_outcomes([self.path], specification=self.spec)

    def test_fill_below_the_minimum_stays_missing(self):
        self.path.write_text(
            "ticker,period_end,measure,pairs,delta,se\n"
            "EX1,2019-03-31,fill,29,,\nEX1,2019-06-30,fill,30,1.5,0.4\n"
        )
        self.assertEqual(list(read_fill(self.path, "fill")), [("EX1", date(2019, 6, 30))])
        with self.assertRaises(ValueError):
            read_fill(self.path, "off_lot")


class Rows(unittest.TestCase):
    def test_calendar_quarter_of_the_midpoint(self):
        # Same cases as calendarQuarterOf in the app: fiscal Q4 ending January.
        self.assertEqual(calendar_quarter(date(2023, 10, 31), date(2024, 1, 31)), "2023Q4")
        self.assertEqual(calendar_quarter(date(2023, 12, 31), date(2024, 3, 31)), "2024Q1")

    def test_small_segments_join_home_and_hardlines(self):
        firms = {f"A{i}": {"segment": "food_consumables"} for i in range(5)}
        firms |= {f"B{i}": {"segment": "apparel_department"} for i in range(4)}
        got = segments_of(firms, firms)
        self.assertEqual(got["A0"], "food_consumables")
        self.assertEqual(got["B0"], "home_hardlines")

    def test_p1_uses_the_quarter_alone_where_a_segment_is_thin(self):
        end = date(2020, 3, 31)
        firms = {"A": "s", "B": "s", "C": "s", "D": "t", "E": "t"}
        x = {(t, end): 1.0 for t in firms}
        quarter = dict.fromkeys(x, "2020Q1")
        cells = lambda thin: {r.firm: r.cell for r in build_rows(x, x, quarter, firms, False, thin)}  # noqa: E731
        self.assertEqual(cells(True), {"A": "s 2020Q1", "B": "s 2020Q1", "C": "s 2020Q1",
                                       "D": "2020Q1", "E": "2020Q1"})
        self.assertEqual(cells(False)["D"], "t 2020Q1")


class Study(unittest.TestCase):
    def test_a_built_in_link_is_found_and_confirmed_and_placebos_are_not(self):
        facts, fill, off, quarter, outcomes = world(0.4)
        first = run(fill, outcomes, quarter, facts, off, draws=399, workers=1)
        for t, r in first["tests"].items():
            self.assertTrue(r["rejects"], t)
            self.assertLess(r["low"], 0.4)
            self.assertGreater(r["high"], 0.4)
            self.assertLess(first["placebos"]["other_firm"][t]["p"], 0.01)
            self.assertLess(abs(first["placebos"]["off_lot"][t]["beta"]), 0.2)
        self.assertLess(abs(first["placebos"]["shifted_announcement"]["beta"]), 0.2)
        second = run(fill, outcomes, quarter, facts, in_sample=first, draws=399, workers=1)
        self.assertTrue(all(c["confirmed"] for c in second["confirmation"].values()))
        self.assertNotIn("placebos", second)
        self.assertEqual(second["tests"]["P4"]["quarters"], 7)

    def test_in_sample_run_ignores_held_out_rows(self):
        facts, fill, _, quarter, outcomes = world(0.0)
        a = run(fill, outcomes, quarter, facts, draws=99, workers=1)
        for column in outcomes.values():
            for k in column:
                if k[1] >= date(2025, 1, 1):
                    column[k] = 1e6
        self.assertEqual(a, run(fill, outcomes, quarter, facts, draws=99, workers=1))

    def test_too_small_a_panel_is_not_feasible(self):
        facts, fill, _, quarter, outcomes = world(0.4, firms=19)
        self.assertEqual(run(fill, outcomes, quarter, facts, workers=1)["status"], "not feasible")

    def test_p1_drops_out_and_holm_covers_the_rest(self):
        facts, fill, _, quarter, outcomes = world(0.0)
        outcomes["y1"] = {k: v for k, v in outcomes["y1"].items() if k[0] in ("EX00", "EX01")}
        got = run(fill, outcomes, quarter, facts, draws=99, workers=1)
        self.assertEqual(set(got["tests"]), {"P2", "P3", "P4"})
        self.assertEqual(got["not_run"], {"P1": "not feasible"})
        least = min(got["tests"].values(), key=lambda r: r["p_bootstrap"])
        self.assertAlmostEqual(least["p_holm"], min(1, 3 * least["p_bootstrap"]))

    def test_confirmation_rule(self):
        def r(beta, low, high, rejects=True):
            return {"status": "estimated", "beta": beta, "low": low, "high": high, "rejects": rejects}

        self.assertTrue(confirm(r(1, 0.5, 1.5), r(1, 0.1, 2))["confirmed"])
        for a, b in (
            (r(1, 0, 2, False), r(1, 0.1, 2)),
            (r(1, 0.5, 1.5), r(-1, -2, -0.1)),
            (r(1, 0.5, 1.5), r(1, -0.1, 2)),
            (r(-1, -2, -0.5), r(-1, -2, -0.5)),
            (r(1, 0.5, 1.5), {"status": "no estimate"}),
            ({}, r(1, 0.1, 2)),
        ):
            self.assertFalse(confirm(a, b)["confirmed"])


class Power(unittest.TestCase):
    def test_mde_matches_the_power_it_promises(self):
        facts, fill, _, quarter, _ = world(0)
        segment = segments_of(facts, facts)
        got = detectable(fill, quarter, segment, "P2", sd=2.0)
        self.assertAlmostEqual(got["reliability"], 1 - 0.64 / got["sd_of_change_within_effects"] ** 2)
        self.assertGreater(got["mde_holm_first_step"], got["mde"])
        hits = 0
        for i in range(60):
            rng = random.Random(i)
            y = {k: got["mde"] * d.value + rng.gauss(0, 2) for k, d in fill.items()}
            rows = build_rows({k: d.value for k, d in fill.items()}, y, quarter, segment, False, False)
            from regress import Regression

            hits += Regression(rows, True).bootstrap(199).p_value() <= 0.05
        self.assertTrue(0.62 <= hits / 60 <= 0.95, hits / 60)


class CommandLine(unittest.TestCase):
    def test_in_sample_then_held_out(self):
        facts, fill, off, _, outcomes = world(0.4)
        names = {"y1": "transactions", "y2": "comparable_sales", "y3": "revenue_surprise",
                 "y4": "announcement_return", "y4_placebo": "announcement_return_placebo"}
        with tempfile.TemporaryDirectory() as folder:
            d = Path(folder)

            def write(name, header, rows):
                with (d / name).open("w", newline="") as f:
                    csv.writer(f).writerows([header, *rows])

            head = ["ticker", "period_end", "measure", "pairs", "delta", "se"]
            for name, m, source in (("fill.csv", "fill", fill), ("off.csv", "off_lot", off)):
                write(name, head, [[t, e, m, v.pairs, v.value, v.se] for (t, e), v in source.items()])
            write("y.csv", ["ticker", "period_end", "measure", "value"],
                  [[t, e, names[y], v] for y, col in outcomes.items() for (t, e), v in col.items()])
            write("firms.csv", ["ticker", "segment", "grocery"],
                  [[t, f["segment"], f["grocery"]] for t, f in facts.items()])
            write("periods.csv", ["ticker", "period_end", "form"],
                  [[t, e, "10-Q"] for t in facts for e in quarter_ends()])

            def call(*extra):
                return subprocess.run(
                    [sys.executable, str(HERE / "study.py"), "--fill", d / "fill.csv",
                     "--outcomes", d / "y.csv", "--off-lot", d / "off.csv", "--firms",
                     d / "firms.csv", "--periods", d / "periods.csv", *extra],
                    capture_output=True, text=True,
                )

            first = call("--out", d / "a.json")
            self.assertEqual(first.returncode, 0, first.stderr)
            result = json.loads((d / "a.json").read_text())
            self.assertEqual(result["held_out_rows_not_read"], 24 * 7 * 5)
            self.assertEqual(result["draws"], 9999)
            self.assertNotEqual(call("--out", d / "a.json").returncode, 0)  # never overwritten
            second = call("--open-held-out", d / "a.json", "--out", d / "b.json")
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertTrue(json.loads((d / "b.json").read_text())["confirmation"]["P4"]["confirmed"])
            with (d / "y.csv").open("a") as f:
                f.write("EX99,2019-03-31,comparable_sales,1\n")
            changed = call("--open-held-out", d / "a.json", "--out", d / "c.json")
            self.assertNotEqual(changed.returncode, 0)


if __name__ == "__main__":
    unittest.main()
