import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from windows import closed_on, easter, holidays, usable  # noqa: E402


class Holidays(unittest.TestCase):
    def test_easter(self):
        self.assertEqual(easter(2022), date(2022, 4, 17))
        self.assertEqual(easter(2024), date(2024, 3, 31))
        self.assertEqual(easter(2025), date(2025, 4, 20))

    def test_movable_holidays(self):
        h = {name: day for day, name in holidays(2024).items()}
        self.assertEqual(h["Thanksgiving"], date(2024, 11, 28))  # fourth Thursday
        self.assertEqual(h["Memorial Day"], date(2024, 5, 27))  # last Monday of May
        self.assertEqual(h["Labor Day"], date(2024, 9, 2))  # first Monday of September


class Closed(unittest.TestCase):
    def test_christmas_closes_every_chain(self):
        for chain in ("costco", "kroger", "walmart"):
            self.assertEqual(closed_on(chain, date(2023, 12, 25)), "Christmas")

    def test_walmart_closes_on_thanksgiving_from_2020_only(self):
        self.assertIsNone(closed_on("walmart", date(2019, 11, 28)))
        self.assertEqual(closed_on("walmart", date(2020, 11, 26)), "Thanksgiving")
        self.assertIsNone(closed_on("kroger", date(2020, 11, 26)))

    def test_costco_closing_days(self):
        self.assertEqual(closed_on("costco", date(2025, 7, 4)), "Independence Day")
        self.assertEqual(closed_on("costco", date(2024, 3, 31)), "Easter")
        self.assertIsNone(closed_on("costco", date(2024, 3, 30)))

    def test_first_of_january_is_never_counted(self):
        # Sources put images of unknown day on 1 January.
        self.assertIsNone(closed_on("costco", date(2026, 1, 1)))


class Usable(unittest.TestCase):
    def test_needs_a_date_and_a_resolution_within_the_limit(self):
        self.assertTrue(usable({"captured_at": "2022-01-01", "resolution_m": "0.35"}))
        self.assertFalse(usable({"captured_at": "2022-01-01", "resolution_m": "0.5"}))
        self.assertFalse(usable({"captured_at": "", "resolution_m": "0.3"}))
        self.assertFalse(usable({"captured_at": "2022-01-01", "resolution_m": ""}))


if __name__ == "__main__":
    unittest.main()
