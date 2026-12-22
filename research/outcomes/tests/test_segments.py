import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fetch_edgar import segment_of  # noqa: E402


class Segments(unittest.TestCase):
    def test_food_and_consumables(self):
        for sic in (5331, 5399, 5400, 5411, 5499, 5912):
            self.assertEqual(segment_of(sic), "food_consumables", sic)

    def test_apparel_and_department_stores(self):
        for sic in (5311, 5600, 5651, 5699):
            self.assertEqual(segment_of(sic), "apparel_department", sic)

    def test_every_other_retail_code_is_home_and_hardlines(self):
        for sic in (5200, 5211, 5700, 5731, 5940, 5945, 5990):
            self.assertEqual(segment_of(sic), "home_hardlines", sic)

    def test_excluded_retail_codes(self):
        # automotive dealers and fuel, eating places, non-store retail
        for sic in (5500, 5531, 5599, 5800, 5812, 5899, 5960, 5961, 5969):
            self.assertEqual(segment_of(sic), "", sic)

    def test_codes_outside_retail(self):
        for sic in (0, 5199, 6000, 7372):
            self.assertEqual(segment_of(sic), "", sic)


if __name__ == "__main__":
    unittest.main()
