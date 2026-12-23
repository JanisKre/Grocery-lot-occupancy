import json
import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from weather import cell_of, covariates, km, parse, parse_stations, search_url, values_url  # noqa: E402

DAY = date(2022, 1, 15)
# The service's own layout; the first two rows as answered on 23 December
# 2026, the others invented to fail one rule each.
ANSWER = '''"STATION","LATITUDE","LONGITUDE","ELEVATION","DATE","PRCP","PRCP_ATTRIBUTES","SNWD","SNWD_ATTRIBUTES","TMAX","TMAX_ATTRIBUTES"
"USC00050848","39.99282","-105.26683","1673.0","2022-01-15","0.0",",,7,1700","51.0",",,7,","10.0",",,7"
"USW00093067","39.5599","-104.84843","1789.2","2022-01-15","0.0","T,,W",,,"8.3",",,W"
"USC00000001","39.99","-105.26","1600","2022-01-15","99.0",",G,7,0700",,,,
"USS0005J42S","39.99","-105.26","3000","2022-01-15","40.0",",,T",,,,
"USC00000002","39.99","-105.26","1600","2022-01-14","7.0",",,7,0700",,,,
'''


class Weather(unittest.TestCase):
    def setUp(self):
        self.readings = parse(ANSWER, DAY)

    def test_failed_checks_other_days_and_mountain_sites_are_left_out(self):
        self.assertEqual({r.station for r in self.readings}, {"USC00050848", "USW00093067"})
        self.assertEqual(len(self.readings), 5)

    def test_midnight_day_before_nearer_observer(self):
        got = covariates(39.85, -105.1, self.readings)
        self.assertEqual(got["tmax_c_station"], "USW00093067")
        self.assertEqual(got["tmax_c_day"], "midnight")
        # Lying snow is only known from the observer, and says so.
        self.assertEqual((got["snwd_mm"], got["snwd_mm_day"]), ("51", "observer"))
        self.assertNotIn("tmin_c", got)

    def test_too_far_stays_missing(self):
        self.assertEqual(covariates(41.5, -105.1, self.readings), {})

    def test_distance(self):
        self.assertAlmostEqual(km(40, -105, 41, -105), 111.19, 1)

    def test_no_data_and_error_page(self):
        self.assertEqual(parse("", DAY), [])
        with self.assertRaises(ValueError):
            parse("<html>busy</html>", DAY)

    def test_stations_must_fit_one_page(self):
        result = {"stations": [{"id": "USW1"}]}
        self.assertEqual(parse_stations(json.dumps({"count": 1, "results": [result]})), ["USW1"])
        with self.assertRaises(ValueError):
            parse_stations(json.dumps({"count": 2, "results": [result]}))

    def test_requests(self):
        self.assertEqual(cell_of(39.98, -105.25), (79, -211))
        self.assertIn("bbox=40.400,-106.022,39.100,-104.478", search_url((79, -211)))
        self.assertIn("stations=A,B&startDate=2022-01-15", values_url(["A", "B"], DAY))


if __name__ == "__main__":
    unittest.main()
