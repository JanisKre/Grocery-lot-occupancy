import csv
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from compare_store_sources import Grid, load_osm, read_csv  # noqa: E402
from fill_from_atp import (  # noqa: E402
    FIELDS, NEAR_M, median_distance, new_sites, output_row, without_counterpart,
)

# 0.001° of latitude is about 111 m.


def at(lat, ticker="T", banner="B", kind="shop=supermarket", lon=-100.0):
    return {"lat": lat, "lon": lon, "ticker": ticker, "banner": banner, "kind": kind}


class Rules(unittest.TestCase):
    def test_distance_is_the_median_of_matched_stores(self):
        self.assertEqual(round(median_distance([at(40.0), at(41.001), at(42.002)],
                                               [at(40.0), at(41.0), at(42.0)])), 111)
        self.assertIsNone(median_distance([at(40.0)], [at(50.0)]))

    def test_a_mapped_store_is_not_added_again(self):
        # 40.0 is mapped; 40.0010 is too near a mapped one that 40.0 has used up.
        atp = [at(40.0), at(40.001), at(40.008), at(41.0)]
        self.assertEqual([r["lat"] for r in without_counterpart(atp, [at(40.0)])], [40.008, 41.0])

    def test_one_store_per_site(self):
        known = [at(40.0)]
        rows = [at(40.0008, banner="C"), at(40.0008, ticker="U", banner="U"),
                at(41.0, banner="C"), at(41.0012, banner="C"), at(41.0012, banner="D")]
        self.assertEqual([(r["lat"], r["banner"]) for r in new_sites(rows, known)],
                         [(40.0008, "U"), (41.0, "C"), (41.0012, "D")])

    def test_a_drug_store_gives_way_to_any_store_whatever_the_order(self):
        drug = at(40.0, ticker="CVS", banner="CVS", kind="amenity=pharmacy")
        self.assertEqual(new_sites([drug, at(40.0005)], []), [at(40.0005)])
        self.assertEqual(new_sites([drug], [at(40.0005)]), [])
        self.assertEqual(len(new_sites([at(40.0005)], [drug])), 1)

    def test_brand_names_follow_the_banner_table(self):
        row = output_row({"ticker": "KR", "chain": "Kroger banners"},
                         {**at(40.0, banner="Fry's Food Stores"), "state": "AZ", "postcode": "85001",
                          "spider": "kroger_us", "ref": "1", "retrieved_on": "2026-12-19"})
        self.assertEqual((row["banner"], row["lat"]), ("Fry's Food and Drug", "40.000000"))


class Written(unittest.TestCase):
    """The committed file keeps to the rules."""

    @classmethod
    def setUpClass(cls):
        cls.rows = [{**r, "lat": float(r["lat"]), "lon": float(r["lon"])}
                    for r in read_csv(ROOT / "data" / "retail_stores_us_atp.csv")]

    def test_columns_and_counts(self):
        with (ROOT / "data" / "retail_stores_us_atp.csv").open(encoding="utf-8") as f:
            self.assertEqual(next(csv.reader(f)), FIELDS)
        counts = read_csv(ROOT / "data" / "store_fill_counts.csv")
        self.assertEqual(sum(int(c["added"]) for c in counts), len(self.rows))
        self.assertEqual(len({(r["atp_spider"], r["atp_ref"]) for r in self.rows}), len(self.rows))

    def test_firms_are_known_and_every_store_has_a_state(self):
        firms = {f["ticker"] for f in read_csv(ROOT / "data" / "firms.csv")}
        self.assertTrue({r["ticker"] for r in self.rows} <= firms)
        self.assertTrue(all(len(r["state"]) == 2 for r in self.rows))

    def test_no_brand_twice_at_a_site(self):
        stores = load_osm() + self.rows
        grid = Grid(stores)
        first = len(stores) - len(self.rows)
        for i, r in enumerate(self.rows, first):
            near = [j for _, j in grid.within(r, NEAR_M) if j != i]
            self.assertFalse([j for j in near if stores[j]["banner"] == r["banner"]], r)


if __name__ == "__main__":
    unittest.main()
