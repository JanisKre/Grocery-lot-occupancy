import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pairs import km, neighbours  # noqa: E402


def store(ticker, lat, lon):
    return {"ticker": ticker, "lat": str(lat), "lon": str(lon)}


class Distance(unittest.TestCase):
    def test_a_tenth_of_a_degree_of_latitude(self):
        self.assertAlmostEqual(km(40.0, -100.0, 40.1, -100.0), 11.12, places=2)


class Neighbours(unittest.TestCase):
    def test_other_firms_within_15_km_nearest_first(self):
        stores = [
            store("AAA", 40.0, -100.0),
            store("AAA", 40.001, -100.0),  # same firm: never a neighbour
            store("BBB", 40.1, -100.0),  # about 11 km
            store("CCC", 40.01, -100.0),  # about 1 km
            store("DDD", 40.2, -100.0),  # about 22 km: too far
        ]
        got = neighbours(stores)[0]
        self.assertEqual([j for _, j in got], [3, 2])
        self.assertAlmostEqual(got[0][0], 1.11, places=2)

    def test_found_across_grid_cells_and_at_high_latitude(self):
        # 15 km is half a degree of longitude at 64° north: several cells apart.
        stores = [store("AAA", 64.0, -150.0), store("BBB", 64.0, -149.72)]
        self.assertEqual(len(neighbours(stores)[0]), 1)
        self.assertEqual(len(neighbours(stores)[1]), 1)

    def test_a_lone_store_has_none(self):
        self.assertEqual(neighbours([store("AAA", 40.0, -100.0)]), [[]])


if __name__ == "__main__":
    unittest.main()
