import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import geo  # noqa: E402

SQUARE = [(0.0, 0.0), (100.0, 0.0), (100.0, -100.0), (0.0, -100.0), (0.0, 0.0)]
HOLE = [(40.0, -40.0), (60.0, -40.0), (60.0, -60.0), (40.0, -60.0), (40.0, -40.0)]


class Utm(unittest.TestCase):
    def test_on_the_central_meridian(self):
        # 40° N on the central meridian of zone 13: the meridian arc times 0.9996.
        e, n = geo.utm(40.0, -105.0, 13)
        self.assertAlmostEqual(e, 500000.0, places=3)
        self.assertAlmostEqual(n, 4429529.030 * 0.9996, places=2)

    def test_zone(self):
        self.assertEqual(geo.zone_of(-105.0), 13)
        self.assertEqual(geo.zone_of(-122.3), 10)
        self.assertEqual(geo.zone_of(-71.0), 19)

    def test_scale_across_the_central_meridian(self):
        # Close to the central meridian a step in longitude is 0.9996 times
        # the length of the parallel on the ellipsoid.
        lat, step = 47.5, 0.001
        e2 = geo.F * (2 - geo.F)
        nu = geo.A / math.sqrt(1 - e2 * math.sin(math.radians(lat)) ** 2)
        want = geo.K0 * nu * math.cos(math.radians(lat)) * math.radians(step)
        e, _ = geo.utm(lat, -123.0 + step, 10)
        self.assertAlmostEqual(e - 500000.0, want, places=4)

    def test_east_and_west_of_the_meridian_mirror(self):
        e1, n1 = geo.utm(33.0, -117.0 + 2.5, 11)
        e2, n2 = geo.utm(33.0, -117.0 - 2.5, 11)
        self.assertAlmostEqual(e1 - 500000.0, 500000.0 - e2, places=6)
        self.assertAlmostEqual(n1, n2, places=6)


class Polygons(unittest.TestCase):
    def test_area_and_centroid(self):
        self.assertAlmostEqual(abs(geo.ring_area(SQUARE)), 10000.0)
        self.assertEqual(geo.ring_centroid(SQUARE), (50.0, -50.0))

    def test_a_hole_is_outside(self):
        self.assertTrue(geo.in_polygon(10, -10, [SQUARE, HOLE]))
        self.assertFalse(geo.in_polygon(50, -50, [SQUARE, HOLE]))
        self.assertFalse(geo.in_polygon(150, -50, [SQUARE, HOLE]))

    def test_pixels_of_a_hectare(self):
        self.assertEqual(len(geo.pixels([[SQUARE]], 0.0, 0.0)), 100)
        self.assertEqual(len(geo.pixels([[SQUARE, HOLE]], 0.0, 0.0)), 96)

    def test_pixel_indices_count_from_the_upper_left_corner(self):
        got = geo.pixels([[SQUARE]], -20.0, 30.0)
        self.assertEqual(min(got), (2, 3))
        self.assertEqual(max(got), (11, 12))

    def test_overlapping_polygons_count_a_pixel_once(self):
        self.assertEqual(len(geo.pixels([[SQUARE], [SQUARE]], 0.0, 0.0)), 100)

    def test_buildings_are_taken_out(self):
        self.assertEqual(len(geo.pixels([[SQUARE]], 0.0, 0.0, excluded=[[HOLE]])), 96)


class Osm(unittest.TestCase):
    def test_a_closed_way_is_a_ring(self):
        way = {"type": "way", "geometry": [{"lon": 0, "lat": 0}, {"lon": 1, "lat": 0},
                                           {"lon": 1, "lat": 1}, {"lon": 0, "lat": 0}]}
        self.assertEqual(len(geo.element_rings(way)), 1)
        way["geometry"].pop()
        self.assertEqual(geo.element_rings(way), [])

    def test_a_relation_is_stitched_from_its_members(self):
        a = [(0, 0), (1, 0), (1, 1)]
        b = [(0, 0), (0, 1), (1, 1)]  # runs the other way round
        rings = geo.stitch([a, b])
        self.assertEqual(len(rings), 1)
        self.assertEqual(rings[0][0], rings[0][-1])
        self.assertEqual(len(rings[0]), 5)

    def test_an_open_chain_gives_no_ring(self):
        self.assertEqual(geo.stitch([[(0, 0), (1, 0)], [(1, 0), (1, 1)]]), [])


if __name__ == "__main__":
    unittest.main()
