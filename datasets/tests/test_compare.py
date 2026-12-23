import re
import sys
import unittest
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from compare_store_sources import (  # noqa: E402
    atp_rows, atp_runs, clean_name, compare, match, one_per_site, read_csv, snap_closed, snap_row,
)

# 0.001° of latitude is about 111 m.


def at(lat, lon=-100.0, **more):
    return {"lat": lat, "lon": lon, "name": "", "address": "", "end": None, "start": None, **more}


class Matching(unittest.TestCase):
    def test_each_store_is_used_once_nearest_first(self):
        self.assertEqual(match([at(40.0), at(40.002)], [at(40.0021)], 500), {1: 0})

    def test_limit(self):
        self.assertEqual(match([at(40.0)], [at(40.006)], 500), {})
        self.assertEqual(match([at(40.0)], [at(40.006)], 1000), {0: 0})

    def test_far_north_neighbours_in_other_cells_are_found(self):
        # 0.02° of longitude at 70° north is about 760 m.
        self.assertEqual(match([at(70.0, -150.0)], [at(70.0, -150.02)], 1000), {0: 0})

    def test_one_per_site_by_distance_and_by_address(self):
        rows = [at(40.0, address="1 A ST"), at(40.0005), at(41.0, address="1 A ST"), at(42.0)]
        self.assertEqual([r["lat"] for r in one_per_site(rows)], [40.0, 42.0])


class Snap(unittest.TestCase):
    RAW = {"Store Name": "Dollar General  12", "Street Number": "1", "Street Name": "Main St",
           "State": "AL", "Zip Code": "1234", "Latitude": "33.1", "Longitude": "-86.5",
           "Authorization Date": "5/8/2006", "End Date": " "}

    def test_row(self):
        r = snap_row(self.RAW)
        self.assertEqual((r["name"], r["address"]), ("DOLLAR GENERAL 12", "1 MAIN ST 01234"))
        self.assertEqual((r["start"], r["end"]), (date(2006, 5, 8), None))

    def test_no_location_or_territory(self):
        self.assertIsNone(snap_row({**self.RAW, "Latitude": "0", "Longitude": "0"}))
        self.assertIsNone(snap_row({**self.RAW, "Latitude": " "}))
        self.assertIsNone(snap_row({**self.RAW, "State": "PR"}))

    def test_a_lapse_is_not_a_closure(self):
        end = date(2020, 1, 1)
        rows = [at(40.0, end=end), at(41.0, end=end, address="2 B ST"), at(42.0, end=end)]
        alive = [at(40.0005), at(41.01, address="2 B ST")]
        self.assertEqual([r["lat"] for r in snap_closed(rows, alive)], [42.0])

    def test_the_last_end_date_of_a_site_counts(self):
        rows = [at(40.0, end=date(2018, 1, 1)), at(40.0002, end=date(2022, 1, 1))]
        self.assertEqual([r["end"] for r in snap_closed(rows, [])], [date(2022, 1, 1)])


class Atp(unittest.TestCase):
    @staticmethod
    def feature(point=(-100.0, 40.0), **props):
        geometry = {"type": "Point", "coordinates": list(point)} if point else None
        return {"geometry": geometry, "properties": {"brand:wikidata": "Q1", "shop": "x",
                                                     "addr:country": "US", **props}}

    def test_departments_other_brands_and_countries_are_dropped(self):
        pharmacy = self.feature(amenity="pharmacy")
        del pharmacy["properties"]["shop"]
        features = [self.feature(), pharmacy, self.feature(**{"brand:wikidata": "Q2"}),
                    self.feature(**{"addr:country": "CA"}), self.feature(point=None)]
        rows, unlocated = atp_rows(features, "KR", "Q1")
        self.assertEqual((len(rows), unlocated), (1, 1))
        self.assertEqual(len(atp_rows([pharmacy], "CVS", "Q1")[0]), 1)

    def test_counters_and_closed_stores_are_dropped(self):
        features = [self.feature(), self.feature(located_in="Target"),
                    self.feature(end_date="yes"), self.feature(name="Vons - CLOSED"),
                    self.feature(opening_hours="Mo-Su closed"),
                    self.feature(opening_hours="Mo-Sa 08:00-20:00; Su closed")]
        self.assertEqual(len(atp_rows(features, "CVS", "Q1")[0]), 2)

    def test_run_override(self):
        chain = {"atp_run": "r1", "atp_spiders": "a|b@r2"}
        self.assertEqual(atp_runs(chain), [("r1", "a"), ("r2", "b")])


class Compare(unittest.TestCase):
    CHAIN = {"ticker": "T", "chain": "C"}

    def test_counts(self):
        osm = [at(40.0), at(41.0), at(45.0)]
        snap = [at(40.001), at(42.0), at(45.0, end=date(2021, 1, 1)), at(46.0, end=date(2010, 1, 1))]
        count, lists = compare(self.CHAIN, osm, snap, [at(41.0), at(42.001), at(43.0)], 0)
        self.assertEqual((count["snap_open"], count["snap_in_osm"]), (2, 1))
        self.assertEqual((count["atp"], count["atp_in_osm"]), (3, 1))
        self.assertEqual(count["missing_in_both"], 1)
        self.assertEqual([r["sources"] for r in lists["missing"]], ["snap+atp", "atp"])
        self.assertEqual([r["lat"] for r in lists["unconfirmed"]], [45.0])
        self.assertEqual((count["snap_closed_since_2017"], count["osm_at_closed"]), (1, 1))

    def test_a_reference_without_locations_confirms_and_denies_nothing(self):
        count, lists = compare(self.CHAIN, [at(40.0)], None, [], 7)
        self.assertEqual(count["atp_unlocated"], 7)
        self.assertNotIn("osm_unconfirmed", count)
        self.assertEqual(lists["unconfirmed"], [])


class Chains(unittest.TestCase):
    def test_names_go_to_the_right_chain(self):
        rows = read_csv(ROOT / "data" / "source_chains.csv")
        patterns = {c["chain"]: re.compile(c["snap_pattern"]) for c in rows if c["snap_pattern"]}
        for name, chain in {
            "Walmart Supercenter 123": "Walmart", "WAL-MART 9": "Walmart",
            "Sam's Club 4": "Sam's Club", "SAMS MART": None,
            "FRY'S FOOD & DRUG 12": "Kroger banners", "SMITHS MARKET": None,
            "Food 4 Less 350": "Kroger banners", "CITY MARKET": None,
            "DILLON STORE 12": "Kroger banners", "TOM THUMB FOOD STORE 5": None,
            "JEWEL FOOD 3212": "Albertsons banners", "STAR MARKET": None,
            "Family Dollar 77": "Family Dollar", "FIVE STAR DOLLAR": None,
            "BIG LOTS 5": "Big Lots", "TARGET FOOD MART": None,
        }.items():
            hits = [c for c, p in patterns.items() if p.search(clean_name(name))]
            self.assertEqual(hits, [chain] if chain else [], name)

    def test_every_osm_banner_exists_and_every_firm_is_known(self):
        banners = {(b["ticker"], b["brand"]) for b in read_csv(ROOT / "data" / "banners.csv")}
        for c in read_csv(ROOT / "data" / "source_chains.csv"):
            if c["osm_banners"] == "*":
                self.assertIn(c["ticker"], {t for t, _ in banners})
                continue
            for b in c["osm_banners"].split("|"):
                self.assertIn((c["ticker"], b), banners)


if __name__ == "__main__":
    unittest.main()
