"""Checks of the US validation plan (needs Pillow through fetch_tiles; no network, no labels).

    cd training && python -m unittest tests.test_us_plan
"""

from __future__ import annotations

import csv
import io
import json
import random
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)

import us_plan  # noqa: E402
from select_sites import choose, distance_m, position  # noqa: E402


def candidate(i: int, segment="food_consumables", region="south", days=1, lat=None) -> dict:
    return {"id": f"way/{i}", "osm": f"way/{i}", "ticker": f"T{i % 3}", "segment": segment, "state": "FL", "region": region, "lat": lat if lat is not None else 28 + i * 0.02, "lon": -82.0,
            "scenes": {f"2020-0{d + 1}-15": (0.3, "Maxar") for d in range(days)}}  # fmt: skip


class SampleSize(unittest.TestCase):
    def test_known_values(self):
        self.assertEqual(us_plan.sites_needed(0.05, 0.15), 35)  # (1.96 · 0.15 / 0.05)² = 34.6
        self.assertEqual(us_plan.sites_needed(0.05, 0.15, dates=2, rho=0.5), 26)  # two dates are worth 1.33 sites
        self.assertEqual(us_plan.sites_needed(0.05, 0.15, dates=2, rho=1.0), 35)  # a second date that errs alike is worth nothing
        self.assertEqual(us_plan.sites_needed(0.5, 0.15), us_plan.MIN_SITES)

    def test_nonsense_is_refused(self):
        with self.assertRaises(ValueError):
            us_plan.sites_needed(0, 0.15)


class Draw(unittest.TestCase):
    def test_spreads_over_segments_however_many_stores_each_has(self):
        pool = [candidate(i) for i in range(60)] + [candidate(100 + i, segment="home_hardlines") for i in range(10)]
        picked = us_plan.draw_cell(pool, 16, 1, us_plan.Neighbourhood([]), random.Random(1))
        self.assertEqual(sum(s["segment"] == "home_hardlines" for s in picked), 8)

    def test_half_of_the_sites_have_two_dates(self):
        pool = [candidate(i, days=1 + (i % 5 == 0) * 2) for i in range(60)]
        picked = us_plan.draw_cell(pool, 12, 2, us_plan.Neighbourhood([]), random.Random(1))
        self.assertGreaterEqual(sum(len(s["days"]) == 2 for s in picked), 6)

    def test_keeps_400_m_from_training_sites_and_between_sites(self):
        near = [candidate(i, lat=28 + i * 0.001) for i in range(40)]  # 111 m apart
        training = [{"lat": "28.0", "lon": "-82.0"}]
        picked = us_plan.draw_cell(near, 40, 1, us_plan.Neighbourhood(training), random.Random(1))
        points = [(28.0, -82.0), *map(position, picked)]
        self.assertGreater(len(picked), 3)
        self.assertTrue(all(distance_m(a, b) >= 400 for i, a in enumerate(points) for b in points[:i]))


class Scenes(unittest.TestCase):
    def test_source_classes_follow_the_app(self):
        def of(family, source="", collection=""):
            return us_plan.source_class({"family": family, "source": source, "collection": collection})

        self.assertEqual(of("maxar"), "satellite")
        self.assertEqual(of("microsoft"), "orthophoto")
        self.assertEqual(of("semcog", "SEMCOG"), "orthophoto")
        self.assertEqual(of("x", "X", "Orthos 2020"), "orthophoto")
        self.assertIsNone(of("x", "X", "orthorectified"))

    def test_every_bundled_scene_file_can_be_read(self):
        cells = us_plan.scene_candidates(us_plan.SCENE_FILES, us_plan.segments())
        self.assertEqual(set(cells), {c for c, route in us_plan.CELLS.items() if route == "app"})
        for (_, band), sites in cells.items():
            for s in sites:
                for day, (gsd, _) in s["scenes"].items():
                    self.assertEqual(us_plan.band_of(gsd), band)
                    self.assertFalse(day.endswith("-01"))


class WholePlan(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp()) / "validation-us"
        self.addCleanup(shutil.rmtree, self.folder.parent, ignore_errors=True)

    def run_plan(self, *argv: str) -> str:
        out = io.StringIO()
        with mock.patch.object(us_plan, "VALIDATION_US", self.folder), mock.patch.object(sys, "argv", ["us_plan.py", *argv]), redirect_stdout(out):
            us_plan.main()
        return out.getvalue()

    def test_the_repository_gives_the_same_plan_twice_and_never_overwrites_silently(self):
        self.run_plan("draw")
        first = (self.folder / "plan.csv").read_bytes()
        with self.assertRaisesRegex(SystemExit, "labels may rest on it"):
            self.run_plan("draw")
        self.run_plan("draw", "--replace")
        self.assertEqual(first, (self.folder / "plan.csv").read_bytes())
        rows = list(csv.DictReader(io.StringIO(first.decode())))
        self.assertEqual({(r["source"], r["band"]) for r in rows}, set(us_plan.CELLS))
        # Archive images are never put on the list that fetch_tiles.py loads.
        studio = {r["site"] for r in rows if r["route"] == "studio" and r["role"] == "main"}
        with (self.folder / "sites.csv").open(newline="") as f:
            self.assertEqual({r["id"] for r in csv.DictReader(f)}, studio)
        self.assertTrue((self.folder / "BLIND").exists())
        self.assertFalse(json.loads((self.folder / "plan.json").read_text())["cells"][0]["short"])

    def test_status_counts_what_is_labelled_and_names_missing_fill(self):
        self.run_plan("draw")
        with (self.folder / "plan.csv").open(newline="") as f:
            row = next(r for r in csv.DictReader(f) if r["source"] == "satellite" and r["role"] == "main")
        app = self.folder / "app.csv"
        app.write_text(
            "store,osm,captured_at,source,resolution_m,capacity,hand_count,detector,threshold,pilot_only,count_0.50\n"
            f"s,{row['osm']},{row['captured_at']},satellite,{row['resolution_m']},100,30,m 1,0.5,yes,28\n"
        )
        text = self.run_plan("status", "--app", str(app))
        self.assertIn("1 of ", text)
        self.assertIn("11 more needed", text)

    def test_later_training_sites_keep_away_from_the_plan(self):
        store = {"id": "osmw1", "state": "FL", "ticker": "KR", "lat": "28.0", "lon": "-82.0"}
        picked, too_close = choose([store], [], 1, 400, 7, [{"lat": "28.001", "lon": "-82.0"}])
        self.assertEqual((picked, too_close), ([], 1))

    def test_a_dataset_is_built_from_finished_sites_only(self):
        raw = self.folder / "raw"
        raw.mkdir(parents=True)
        (self.folder / "plan.json").write_text("{}")
        box = {"label": "car", "shape_type": "rotation", "points": [[10, 10], [30, 10], [30, 20], [10, 20]]}
        for name, checked in (("OH-a", True), ("OH-b", False)):
            (raw / f"{name}__0_0.jpg").write_bytes(b"x")
            (raw / f"{name}__0_0.json").write_text(json.dumps({"checked": checked, "shapes": [box]}))
        with mock.patch("common.RAW", raw), mock.patch.object(us_plan, "DATA", self.folder):
            text = self.run_plan("build")
        self.assertIn("1 finished of 2", text)
        self.assertEqual([p.name for p in (self.folder / "dataset" / "images" / "test").iterdir()], ["OH-a__0_0.jpg"])
        self.assertTrue((self.folder / "dataset" / "labels" / "test" / "OH-a__0_0.txt").read_text().startswith("0 "))


if __name__ == "__main__":
    unittest.main()
