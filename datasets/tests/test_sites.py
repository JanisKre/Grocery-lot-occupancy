import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from fetch_retail_stores import one_per_site, query  # noqa: E402

# 0.001° of latitude is about 111 m.


def row(ticker, lat, kind="shop=supermarket", osm_type="node", osm_id=1, lon=-100.0):
    return {"ticker": ticker, "kind": kind, "lat": f"{lat:.6f}", "lon": f"{lon:.6f}",
            "osm_type": osm_type, "osm_id": str(osm_id)}


class Sites(unittest.TestCase):
    def test_two_objects_of_one_firm_within_100_m_are_one_store(self):
        rows = [row("AAA", 40.0, osm_type="node", osm_id=5),
                row("AAA", 40.0005, osm_type="way", osm_id=9)]
        kept, counters, doubles = one_per_site(rows)
        self.assertEqual([(r["osm_type"], r["osm_id"]) for r in kept], [("way", "9")])
        self.assertEqual((counters, doubles), (0, 1))

    def test_stores_of_one_firm_further_apart_both_stay(self):
        kept, _, doubles = one_per_site([row("AAA", 40.0), row("AAA", 40.0015, osm_id=2)])
        self.assertEqual((len(kept), doubles), (2, 0))

    def test_stores_of_two_firms_side_by_side_both_stay(self):
        kept, counters, doubles = one_per_site([row("AAA", 40.0), row("BBB", 40.0003, osm_id=2)])
        self.assertEqual((len(kept), counters, doubles), (2, 0, 0))

    def test_a_pharmacy_inside_another_firms_store_is_dropped(self):
        rows = [row("TGT", 40.0, kind="shop=department_store"),
                row("CVS", 40.0003, kind="amenity=pharmacy", osm_id=2)]
        kept, counters, _ = one_per_site(rows)
        self.assertEqual([r["ticker"] for r in kept], ["TGT"])
        self.assertEqual(counters, 1)

    def test_two_drug_stores_of_different_firms_next_to_each_other_stay(self):
        rows = [row("CVS", 40.0, kind="amenity=pharmacy"),
                row("WBA", 40.0003, kind="shop=chemist", osm_id=2)]
        self.assertEqual(len(one_per_site(rows)[0]), 2)

    def test_pharmacy_and_chemist_of_one_drug_store_are_one_store(self):
        rows = [row("CVS", 40.0, kind="amenity=pharmacy"),
                row("CVS", 40.0002, kind="shop=chemist", osm_type="way", osm_id=2)]
        kept, _, doubles = one_per_site(rows)
        self.assertEqual((len(kept), doubles), (1, 1))


class Query(unittest.TestCase):
    def test_quotes_in_a_brand_are_escaped(self):
        self.assertIn('["brand"="A \\"B\\""]', query(['A "B"']))


if __name__ == "__main__":
    unittest.main()
