"""Every figure here is invented; no real sales figure is used."""

import json
import sys
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import fetch_revenue  # noqa: E402
from fill import FiscalCalendar  # noqa: E402
from freeze import NotFrozen, freeze_commit, require_frozen  # noqa: E402
from surprise import CONCEPTS, Revenue, standardised, surprises  # noqa: E402
from validate import check  # noqa: E402

CASES = json.loads((HERE / "outcome_cases.json").read_text(encoding="utf-8"))
PERIODS = {t: {date.fromisoformat(d) for d in ds} for t, ds in CASES["periods"].items()}
TODAY = date.fromisoformat(CASES["today"])


def run(*rows):
    return check([line + "\n" for line in (CASES["header"], *rows)], PERIODS, TODAY)


class Validation(unittest.TestCase):
    def test_valid_rows(self):
        values, problems = run(*CASES["valid"])
        self.assertEqual(problems, [])
        self.assertEqual([v.value for v in values], [1.5, -0.4, 0.75])
        self.assertEqual(values[1].ticker, "KR")

    def test_one_bad_row_refuses_the_file(self):
        for row, code in CASES["invalid"]:
            with self.subTest(code=code, row=row):
                self.assertEqual(run(CASES["valid"][0], row), ([], [(code, 3)]))

    def test_duplicates_missing_columns_and_empty_files(self):
        self.assertEqual(run(*[CASES["valid"][0]] * 2)[1], [("duplicate", 3)])
        self.assertEqual(run()[1], [("no-rows", None)])
        self.assertEqual(
            check(["ticker,period_end,measure,value,accession\n"], PERIODS, TODAY)[1],
            [("missing-column", None)],
        )


class Freeze(unittest.TestCase):
    TABLE = "## Freeze and amendments\n\n| Date | Commit | Change | Reason |\n| --- | --- | --- | --- |\n{}\n\n## Sources\n"

    def test_only_a_dated_commit_freezes(self):
        self.assertIsNone(freeze_commit(self.TABLE.format("| – | – | not frozen | – |")))
        self.assertIsNone(freeze_commit(self.TABLE.format("| 2027-01-05 | – | frozen | – |")))
        self.assertIsNone(freeze_commit("| 2027-01-05 | 17c2dcc | frozen | |"))
        row = "| 2027-01-05 | `17c2dcc` | frozen | – |"
        self.assertEqual(freeze_commit(self.TABLE.format(row)), "17c2dcc")

    def test_the_fetcher_loads_nothing_before(self):
        def refuse(*_):
            raise NotFrozen("not frozen")

        with (
            mock.patch.object(fetch_revenue, "require_frozen", refuse),
            mock.patch.object(fetch_revenue, "get_facts") as get,
            mock.patch.object(sys, "argv", ["fetch_revenue.py"]),
            mock.patch("builtins.print"),
        ):
            self.assertEqual(fetch_revenue.main(), 1)
            get.assert_not_called()

    def test_reads_a_specification_file(self):
        path = mock.Mock(read_text=lambda encoding: "no table", **{"name": "S.md"})
        path.name = "S.md"
        with self.assertRaises(NotFrozen):
            require_frozen(path)


def quarter_ends(n, first=date(2018, 3, 31), days=91):
    return [first + timedelta(days=days * i) for i in range(n)]


class Surprises(unittest.TestCase):
    def revenue(self, ends, weekly, concept=CONCEPTS[0]):
        return [
            Revenue("X", ends[i - 1] + timedelta(days=1), ends[i], concept, w * 13, f"a{i}", "2027-01-05")
            for i, w in enumerate(weekly, 1)
        ]

    def test_reference_value(self):
        # Changes 1…8, then 9: mean 4.5, standard deviation √6.
        self.assertAlmostEqual(standardised(9, [1, 2, 3, 4, 5, 6, 7, 8]), 4.5 / 6**0.5)
        self.assertIsNone(standardised(9, [1, 2, 3]))
        self.assertIsNone(standardised(9, [2] * 8))

    def test_needs_twelve_quarters_before(self):
        ends = quarter_ends(14)
        weekly = [100.0] * 4
        for i, change in enumerate([1, 2, 3, 4, 5, 6, 7, 8, 9]):
            weekly.append(weekly[i] + change)
        out = surprises(self.revenue(ends, weekly), FiscalCalendar({"X": ends}))
        self.assertEqual([r.period_end for r in out], [ends[13]])
        self.assertAlmostEqual(out[0].value, 4.5 / 6**0.5)
        self.assertEqual(out[0].accession, "a13")
        gap = [r for r in self.revenue(ends, weekly) if r.end != ends[7]]
        self.assertEqual(surprises(gap, FiscalCalendar({"X": ends})), [])

    def test_length_of_the_quarter_is_taken_out(self):
        start = date(2020, 1, 1)
        long = Revenue("X", start, start + timedelta(days=16 * 7 - 1), CONCEPTS[0], 1600, "a", "d")
        self.assertAlmostEqual(long.per_week, 100)

    def test_legs_share_a_concept(self):
        ends = quarter_ends(14)
        weekly = [100.0] * 4
        for i, change in enumerate([1, 2, 3, 4, 5, 6, 7, 8, 9]):
            weekly.append(weekly[i] + change)
        rows = self.revenue(ends, weekly, CONCEPTS[2])
        # The new concept starts with the comparative of the year before.
        new = [r for r in self.revenue(ends, [w * 2 for w in weekly]) if r.end >= ends[13]]
        out = surprises(rows + new, FiscalCalendar({"X": ends}))
        self.assertAlmostEqual(out[0].value, 4.5 / 6**0.5)


class Facts(unittest.TestCase):
    def facts(self, *rows):
        return {"facts": {"us-gaap": {CONCEPTS[0]: {"units": {"USD": [
            dict(zip(("start", "end", "val", "accn", "filed", "form"), r)) for r in rows
        ]}}}}}

    def test_first_filing_wins_and_the_fourth_quarter_is_derived(self):
        facts = self.facts(
            ("2023-01-01", "2023-03-31", 10, "a1", "2023-05-01", "10-Q"),
            ("2023-01-01", "2023-03-31", 99, "a5", "2024-05-01", "10-Q"),
            ("2023-01-01", "2023-09-30", 33, "a3", "2023-11-01", "10-Q"),
            ("2023-01-01", "2023-12-31", 47, "a4", "2024-02-01", "10-K"),
            ("2023-04-01", "2023-06-30", 5, "x", "2023-06-01", "8-K"),
        )
        rows = fetch_revenue.quarterly(facts, CONCEPTS[0])
        self.assertEqual(
            [(r["end"].isoformat(), r["usd"], r["accession"], r["derived"]) for r in rows],
            [("2023-03-31", 10, "a1", False), ("2023-12-31", 14, "a4", True)],
        )
        self.assertEqual(rows[1]["start"], date(2023, 10, 1))

    def test_held_out_quarters_stay_out(self):
        facts = self.facts(
            ("2024-07-01", "2024-09-28", 10, "a1", "2024-11-01", "10-Q"),
            ("2024-12-29", "2025-03-29", 11, "a2", "2025-05-01", "10-Q"),
        )
        known = {date(2024, 9, 30), date(2025, 3, 29)}
        ends = lambda held: [r["period_end"] for r in fetch_revenue.rows_of("X", facts, known, held, "d")]  # noqa: E731
        self.assertEqual(ends(False), ["2024-09-30"])
        self.assertEqual(ends(True), ["2024-09-30", "2025-03-29"])


if __name__ == "__main__":
    unittest.main()
