"""Checks of the store selection, the tile fetcher and the app harvest (no torch, no network).

    cd training && .venv/bin/python -m unittest discover -s tests
"""

from __future__ import annotations

import csv
import io
import json
import sqlite3
import sys
import tempfile
import unittest
from collections import Counter
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
from PIL import Image  # noqa: E402

import common  # noqa: E402
import fetch_tiles  # noqa: E402
import harvest_app  # noqa: E402
import make_dataset  # noqa: E402
import passport  # noqa: E402
import release_candidate  # noqa: E402
import select_sites  # noqa: E402
from common import DATA  # noqa: E402

STUDY_COLUMNS = ["ticker", "banner", "name", "kind", "state", "postcode", "lat", "lon", "osm_type", "osm_id", "retrieved_on"]
STORES = [
    ("WMT", "shop=supermarket", "OH", 40.1030, -83.00, "way", "101"),  # 330 m from the listed site
    ("WMT", "shop=supermarket", "OH", 40.1001, -83.0001, "node", "102"),  # 15 m from it
    ("KR", "shop=supermarket", "OH", 40.50, -82.50, "way", "103"),
    ("CVS", "amenity=pharmacy", "MA", 42.30, -71.10, "node", "104"),
    ("KR", "shop=supermarket", "TX", 30.00, -97.00, "way", "105"),  # 0.6 m imagery only
    ("KR", "shop=supermarket", "", 41.00, -83.00, "way", "106"),  # no state in OSM
]


def write_stores(path: Path) -> None:
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(STUDY_COLUMNS)
        for ticker, kind, state, lat, lon, osm_type, osm_id in STORES:
            w.writerow([ticker, "Banner", f"{ticker} store", kind, state, "", lat, lon, osm_type, osm_id, "2026-12-22"])


def run(module, *argv: str) -> str:
    out = io.StringIO()
    with mock.patch.object(sys, "argv", [module.__name__, *argv]), redirect_stdout(out):
        module.main()
    return out.getvalue()


class SandboxCase(unittest.TestCase):
    def setUp(self):
        DATA.mkdir(parents=True, exist_ok=True)
        self.sites = DATA / "sites.csv"

    def tearDown(self):
        for p in [self.sites, DATA / "own.csv", common.TEST_SITES, common.APP_SITES, common.TILE_META, *DATA.glob("sites-added-*.txt")]:
            p.unlink(missing_ok=True)
        for p in common.RAW.glob("OH-osmw1__*"):
            p.unlink()


class SelectSites(SandboxCase):
    def select(self, *argv: str) -> list[dict]:
        write_stores(DATA / "own.csv")
        run(select_sites, str(DATA / "own.csv"), *argv)
        with self.sites.open() as f:
            return list(csv.DictReader(f))

    def test_only_states_with_sharp_imagery(self):
        rows = self.select("--count", "10", "--min-distance", "0")
        self.assertCountEqual([r["id"] for r in rows], ["osmw101", "osmn102", "osmw103", "osmn104"])
        self.assertEqual({r["id"]: r["radius_m"] for r in rows}["osmn104"], "80")  # a drug store's lot is small
        self.assertEqual({r["id"]: r["radius_m"] for r in rows}["osmw103"], "160")

    def test_extend_keeps_existing_rows_and_skips_close_sites(self):
        self.sites.write_text("id,lat,lon,state,radius_m,ticker,chain,name\nosmw900,40.10,-83.00,OH,160,TGT,Target,Target\n")
        rows = self.select("--extend", "--count", "5", "--test-share", "0.5")
        self.assertEqual(rows[0]["id"], "osmw900")  # unchanged and first
        self.assertCountEqual([r["id"] for r in rows[1:]], ["osmw103", "osmn104"])
        added = next(DATA.glob("sites-added-*.txt")).read_text().split()
        self.assertCountEqual(added, ["OH-osmw103", "MA-osmn104"])
        self.assertEqual(common.test_sites(), set(added))  # at least one test site per state

    def test_an_existing_list_is_never_overwritten_silently(self):
        self.sites.write_text("id,lat,lon,state\n")
        with self.assertRaises(SystemExit):
            self.select("--count", "5")

    def test_picks_spread_over_states_and_chains(self):
        stores = [
            {"id": f"{st}{t}{i}", "state": st, "ticker": t, "lat": 30 + s * 2 + i * 0.1, "lon": -80 - k}
            for s, st in enumerate(("AZ", "CT", "OH"))
            for k, t in enumerate(("WMT", "KR", "COST"))
            for i in range(10)
        ]
        chosen, _ = select_sites.choose(stores, [], 18, 400, 7)
        self.assertEqual(Counter(r["state"] for r in chosen), {"AZ": 6, "CT": 6, "OH": 6})
        self.assertEqual(Counter(r["ticker"] for r in chosen), {"WMT": 6, "KR": 6, "COST": 6})
        self.assertEqual(chosen, select_sites.choose(list(reversed(stores)), [], 18, 400, 7)[0])

    def test_reads_both_layouts_of_the_repository(self):
        folder = select_sites.STORES_CSV.parent
        for name in ("retail_stores_us_all.csv", "grocery_stores_us_10.csv"):
            with (folder / name).open(encoding="utf-8-sig") as f:
                self.assertIsNotNone(select_sites.layout_of(next(csv.reader(f))), name)
        self.assertEqual(len(select_sites.read_stores(folder / "grocery_stores_us_10.csv")), 10)


class PickTest(unittest.TestCase):
    sites = [f"{st}-osmw{i}" for st, n in (("AZ", 6), ("OH", 3), ("VT", 1)) for i in range(n)]

    def test_share_per_state_with_at_least_one(self):
        picked = select_sites.pick_test(self.sites, 0.5, 7)
        self.assertEqual(Counter(p.split("-")[0] for p in picked), {"AZ": 3, "OH": 2, "VT": 1})

    def test_reproducible(self):
        self.assertEqual(select_sites.pick_test(self.sites, 0.5, 7), select_sites.pick_test(list(reversed(self.sites)), 0.5, 7))


def feature(oid: int, gsd: float | None, day: int, size: float = 100.0) -> dict:
    return {
        "attributes": {"OBJECTID": oid, "Name": f"img{oid}", "State": "OH", "acquisition_date": day, "resolution_value": gsd, "resolution_units": "METER"},
        "geometry": {"rings": [[[-size, -size], [size, -size], [size, size], [-size, size], [-size, -size]]]},
    }


class PickImage(unittest.TestCase):
    bbox = (-50.0, -50.0, 50.0, 50.0)

    def test_newest_sharp_image_that_covers_the_whole_site(self):
        images = [feature(1, 0.3, 100), feature(2, 0.3, 200), feature(3, 0.6, 300), feature(4, 0.3, 400, size=40)]
        self.assertEqual(fetch_tiles.pick_image(images, self.bbox, 0.35)["OBJECTID"], 2)

    def test_coarse_imagery_is_refused_with_its_resolution(self):
        with self.assertRaisesRegex(fetch_tiles.NoImage, "0.6 m per pixel"):
            fetch_tiles.pick_image([feature(1, 0.6, 100)], self.bbox, 0.35)

    def test_an_image_without_stated_resolution_is_never_used(self):
        with self.assertRaises(fetch_tiles.NoImage):
            fetch_tiles.pick_image([feature(1, None, 100)], self.bbox, 0.35)


class FetchSite(SandboxCase):
    row = {"id": "osmw1", "lat": "40.1", "lon": "-83.0", "state": "OH", "radius_m": "60"}

    def fetch(self, img: Image.Image) -> tuple[int, dict]:
        answers = [{"features": [feature(9, 0.3, 1690675200000, size=3e7)]}]
        common.RAW.mkdir(parents=True, exist_ok=True)
        with mock.patch.object(fetch_tiles, "http_json", side_effect=answers), mock.patch.object(fetch_tiles, "http_image", return_value=img):
            return fetch_tiles.fetch_site(self.row, None, 80, 0.35, common.RAW)

    def test_resolution_and_capture_date_are_recorded_per_tile(self):
        n, _ = self.fetch(Image.effect_noise((1280, 1280), 60).convert("RGB"))
        self.assertEqual(n, 2)
        self.assertEqual(len(list(common.RAW.glob("OH-osmw1__*.jpg"))), 4)
        with common.TILE_META.open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 4)
        self.assertEqual({(r["native_gsd_m"], r["captured"], r["image"], r["publishable"]) for r in rows}, {("0.3", "2023-07-30", "img9", "yes")})
        self.assertEqual(common.native_gsd("OH-osmw1"), 0.3)
        self.assertIsNone(common.native_gsd("OH-osmw2"))

    def test_a_site_with_missing_image_data_gets_no_tiles(self):
        img = Image.effect_noise((1280, 1280), 60).convert("RGB")
        img.paste((0, 0, 0), (0, 0, 640, 640))
        with self.assertRaises(fetch_tiles.NoImage):
            self.fetch(img)
        self.assertEqual(list(common.RAW.glob("OH-osmw1__*.jpg")), [])


OWN = """
name = "Example orthos"
kind = "wms"
url = "https://example.org/wms"
layer = "rgb"
native_gsd_m = 0.15
captured = "2024"
licence = "CC BY 4.0"
licence_url = "https://creativecommons.org/licenses/by/4.0/"
attribution = "Example"
publishable = false
states = ["NC"]
"""


class OwnSource(unittest.TestCase):
    def load(self, text: str) -> dict | None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "tile_source.toml"
            path.write_text(text)
            return fetch_tiles.own_source(path)

    def test_a_complete_source_is_accepted(self):
        self.assertEqual(self.load(OWN)["states"], ["NC"])

    def test_missing_licence_plain_http_and_unknown_kind_are_refused(self):
        for bad in (OWN.replace("licence = ", "x = "), OWN.replace("https://example", "http://example"), OWN.replace('"wms"', '"ftp"')):
            with self.assertRaises(SystemExit):
                self.load(bad)

    def test_a_source_coarser_than_the_limit_is_refused(self):
        with self.assertRaises(fetch_tiles.NoImage):
            fetch_tiles.own_image({**self.load(OWN), "native_gsd_m": 0.6}, (0, 0, 1, 1), 640, 0.35)


class TileProvenance(SandboxCase):
    def setUp(self):
        super().setUp()
        self.train = DATA / "dataset" / "images" / "train"
        self.train.mkdir(parents=True, exist_ok=True)
        (self.train / "OH-osmw1__0_0.jpg").write_bytes(b"")

    def tearDown(self):
        super().tearDown()
        (self.train / "OH-osmw1__0_0.jpg").unlink()
        self.train.rmdir()

    def meta(self, **fields) -> None:
        row = {"tile": "OH-osmw1__0_0.jpg", "state": "OH", "native_gsd_m": 0.3, "captured": "2023-07-30", "source": common.NAIP_SOURCE, "publishable": "yes", **fields}
        common.TILE_META.unlink(missing_ok=True)
        fetch_tiles.append_tile_meta([row])

    def gate(self) -> bool:
        summary = {"wape": 0, "bias": 0, "sites": 1}
        rows = release_candidate.gates({"lineageSources": []}, summary, False, None, 0)
        return next(g["passed"] for g in rows if g["gate"] == "imagery-licences")

    def test_lineage_and_licence_gate_follow_the_tile_metadata(self):
        self.assertEqual(passport.dataset_sources(self.train), ["osm-sites", "unknown-ancestry"])
        self.assertFalse(self.gate())
        self.meta()
        self.assertEqual(passport.dataset_sources(self.train), ["osm-sites", "us-naip"])
        self.assertTrue(self.gate())
        self.assertIn("1 sites in OH, 0.3 m per pixel, captured 2023-07-30", release_candidate.notice())
        self.meta(source="Example orthos", publishable="no")
        self.assertEqual(passport.dataset_sources(self.train), ["osm-sites", "own-tiles"])
        self.assertFalse(self.gate())


def app_schema() -> str:
    """The tables as the app creates them, so a change there fails here."""
    source = (common.ROOT.parent / "desktop-app/src/main/db/database.ts").read_text(encoding="utf-8")
    return source.split("const SCHEMA = `", 1)[1].split("`;", 1)[0]


class Harvest(SandboxCase):
    def setUp(self):
        super().setUp()
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Path(self.tmp.name) / "lot-occupancy.db"
        store = lambda i, lat, state="OH", osm=None: {"id": i, "lat": lat, "lon": -83.0, "state": state, "osm": osm, "ticker": "KR", "chain": "Kroger"}  # noqa: E731
        lists = [
            ("w1", {"synthetic": False, "stores": [store("a", 40.1, osm="way/11"), store("b", 40.2), store("c", 40.3), store("d", 30.0, "TX")]}),
            ("w2", {"synthetic": True, "stores": [store("a", 41.0)]}),
        ]
        reviews = [("w1", "a", "miscounted"), ("w1", "b", "miscounted"), ("w1", "c", "snow"), ("w1", "d", "miscounted"), ("w2", "a", "miscounted")]
        con = sqlite3.connect(self.db)
        con.executescript(app_schema())
        for i, data in lists:
            con.execute("INSERT INTO watchlists VALUES (?, ?, '', '', ?)", (i, i, int(data["synthetic"])))
            con.executemany("INSERT INTO stores VALUES (?, ?, ?)", [(i, s["id"], json.dumps(s)) for s in data["stores"]])
        con.executemany("INSERT INTO scene_reviews VALUES (?, ?, 'scene', ?)", [(w, s, json.dumps({"excluded": e})) for w, s, e in reviews])
        con.commit()
        con.close()

    def tearDown(self):
        super().tearDown()
        self.tmp.cleanup()

    def test_miscounted_stores_become_training_only_sites(self):
        run(harvest_app, "--db", str(self.db))
        with self.sites.open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(rows[0]["id"], "osmw11")
        self.assertRegex(rows[1]["id"], r"^app[0-9a-f]{10}$")  # not in OpenStreetMap: no name, no chain
        self.assertEqual((rows[1]["chain"], len(rows)), ("", 2))  # snow, the synthetic example and Texas are left out
        names = {f"OH-{r['id']}" for r in rows}
        self.assertEqual(common.train_only_sites(), names)
        sites = sorted(names) + [f"OH-osmw{i}" for i in range(50, 58)]
        with mock.patch.object(make_dataset, "previous_split", return_value=(set(), set())):
            self.assertFalse(names & make_dataset.split_sites(sites, 0.9, 7, resplit=True))

    def test_running_twice_adds_nothing_new(self):
        run(harvest_app, "--db", str(self.db))
        before = self.sites.read_text()
        run(harvest_app, "--db", str(self.db))
        self.assertEqual(self.sites.read_text(), before)

    def test_another_schema_is_reported(self):
        empty = Path(self.tmp.name) / "empty.db"
        sqlite3.connect(empty).execute("CREATE TABLE x (y)")
        with self.assertRaisesRegex(SystemExit, "read_miscounted_stores"):
            harvest_app.read_miscounted_stores(empty)


if __name__ == "__main__":
    unittest.main()
