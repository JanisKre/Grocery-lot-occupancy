"""Checks of the US detector report on constructed counts (standard library only, no labels).

    cd training && python -m unittest tests.test_us_report

No figure here says anything about the real detector.
"""

from __future__ import annotations

import csv
import io
import json
import random
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import us_report  # noqa: E402
from us_report import Record, build, describe, halves, markdown, propagate  # noqa: E402

ROUNDS = 200


def lots(sites: int, recall, *, source="satellite", gsd=0.3, dates=2, capacity=400, boxes=False, seed=1) -> list[Record]:
    """Lots of known fill; the detector finds the share `recall(fill)` at 0.5, more below, fewer above."""
    rng = random.Random(seed)
    out = []
    for i in range(sites):
        base = rng.uniform(0.15, 0.8)
        for d in range(dates):
            truth = round(capacity * max(0.02, base + rng.uniform(-0.1, 0.1)))
            found = {t: round(truth * (recall(truth / capacity) + (0.5 - t))) for t in (0.4, 0.5, 0.6)}
            out.append(
                Record(f"{source}-{gsd}-{i}", f"2020-05-0{d + 2}", source, gsd, truth, found, capacity, {t: (round(0.9 * n), n, truth) for t, n in found.items()} if boxes else {})
            )
    return out


class Figures(unittest.TestCase):
    def test_a_constant_miss_rate_is_found_as_bias_and_slope(self):
        f = describe(lots(40, lambda _: 0.9), 0.5, ROUNDS)
        self.assertAlmostEqual(f["relativeBias"]["value"], -0.1, 2)
        self.assertAlmostEqual(f["fillSlope"]["value"], 0.9, 2)
        self.assertAlmostEqual(f["changeSlope"]["value"], 0.9, 1)
        low, high = f["relativeBias"]["interval"]
        self.assertLessEqual(low, -0.1 + 1e-3)
        self.assertGreaterEqual(high, -0.1 - 1e-3)

    def test_undercounting_in_dense_lots_shows_by_fill_and_in_the_slope(self):
        f = describe(lots(120, lambda fill: 1 - 0.4 * fill), 0.5, ROUNDS)
        bands = f["biasByFill"]
        self.assertGreater(bands["20-40%"]["value"], bands["over 60%"]["value"])
        # d/df of f − 0.4 f² around half full: about 0.6, far below the mean recall of 0.8.
        self.assertLess(f["fillSlope"]["value"], 0.7)
        self.assertEqual(f["draftVerdict"], "misses")

    def test_precision_and_recall_need_boxes(self):
        without = describe(lots(20, lambda _: 1.0), 0.5, ROUNDS)
        self.assertIsNone(without["precision"]["value"])
        self.assertEqual(without["recall"]["reason"], "0 of 12 sites")
        with_boxes = describe(lots(20, lambda _: 1.0, boxes=True), 0.5, ROUNDS)
        self.assertAlmostEqual(with_boxes["precision"]["value"], 0.9, 2)

    def test_lots_that_are_equally_full_give_no_slope(self):
        rows = [Record(str(i), "2020-05-02", "satellite", 0.3, 200 + i % 2, {0.5: 190}, 400) for i in range(20)]
        self.assertIsNone(describe(rows, 0.5, ROUNDS)["fillSlope"]["value"])

    def test_the_same_input_gives_the_same_intervals(self):
        rows = lots(15, lambda _: 0.95)
        self.assertEqual(describe(rows, 0.5, ROUNDS), describe(list(reversed(rows)), 0.5, ROUNDS))


class Threshold(unittest.TestCase):
    def test_sites_that_choose_are_not_reported(self):
        rows = lots(40, lambda _: 0.9)
        choosing, reporting = halves(rows)
        self.assertFalse(choosing & reporting)
        self.assertEqual((len(choosing), len(reporting)), (20, 20))
        r = build(rows, "model 1", rounds=ROUNDS)["sources"]["satellite"]
        # At 0.4 the constructed detector finds 90 % + 10 % of the vehicles.
        self.assertEqual((r["threshold"], r["thresholdBasis"]), (0.4, "chosen on the other half"))
        self.assertEqual(r["all"]["sites"], 20)

    def test_a_threshold_fixed_beforehand_uses_every_site(self):
        r = build(lots(14, lambda _: 1.0), "model 1", {"satellite": 0.5}, ROUNDS)["sources"]["satellite"]
        self.assertEqual((r["threshold"], r["thresholdBasis"], r["all"]["sites"]), (0.5, "fixed", 14))

    def test_a_threshold_that_was_not_counted_is_refused(self):
        r = build(lots(14, lambda _: 1.0), "model 1", {"satellite": 0.55}, ROUNDS)["sources"]["satellite"]
        self.assertEqual(r["status"], "refused")


class Refusal(unittest.TestCase):
    def test_too_few_sites_give_no_number(self):
        report = {**build(lots(11, lambda _: 1.0), "model 1", {"satellite": 0.5}, ROUNDS), "date": "2026-12-23"}
        self.assertEqual(report["sources"]["satellite"]["reason"], "11 of 12 sites")
        self.assertEqual(report["sources"]["orthophoto"]["reason"], "nothing is labelled")
        self.assertNotIn("Mean absolute error", markdown(report))

    def test_too_few_in_a_half_give_no_number(self):
        r = build(lots(20, lambda _: 1.0), "model 1", rounds=ROUNDS)["sources"]["satellite"]
        self.assertIn("10 of 12 sites", r["reason"])

    def test_too_few_vehicles_give_no_number(self):
        r = build(lots(14, lambda _: 1.0, capacity=5), "model 1", {"satellite": 0.5}, ROUNDS)["sources"]["satellite"]
        self.assertIn("labelled vehicles", r["reason"])

    def test_a_thin_band_is_refused_beside_a_full_one(self):
        rows = lots(14, lambda _: 1.0) + lots(3, lambda _: 1.0, gsd=0.34)
        bands = build(rows, "model 1", {"satellite": 0.5}, ROUNDS)["sources"]["satellite"]["bands"]
        self.assertEqual(bands["0.32-0.35"]["refused"], "3 of 12 sites")
        self.assertEqual(bands["0.20-0.32"]["sites"], 14)

    def test_coarse_images_are_counted_out(self):
        self.assertEqual(build(lots(14, lambda _: 1.0, gsd=0.5), "model 1", rounds=ROUNDS)["tooCoarse"], 28)


class Propagation(unittest.TestCase):
    def test_a_constant_miss_rate_shrinks_the_change(self):
        out = propagate(0.40, 0.43, 0.9, false_fill=0.05)  # false detections cancel
        self.assertAlmostEqual(out["measured"], 0.9 * 0.03)

    def test_a_miss_rate_that_grows_with_fill_shrinks_it_further(self):
        out = propagate(0.40, 0.43, 0.98, 0.15)
        self.assertAlmostEqual(out["measured"], 0.03 * (0.98 - 0.15 * 0.83))

    def test_a_different_resolution_a_year_earlier_makes_a_change_out_of_nothing(self):
        out = propagate(0.40, 0.40, 0.966, recall_before=0.895)  # −3.4 % at 0.30 m, −10.5 % at 0.40 m
        self.assertAlmostEqual(out["error"], 0.0284)


class CommandLine(unittest.TestCase):
    COLUMNS = ["store", "osm", "ticker", "state", "captured_at", "source", "resolution_m", "capacity", "hand_count", "detector", "threshold", "pilot_only", "count_0.45", "count_0.50"]

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())

    def write(self, sites: int, detector: str = "lot_vehicles 1") -> Path:
        path = self.dir / "app.csv"
        with path.open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(self.COLUMNS)
            for i in range(sites):
                w.writerow([f"s{i}", f"way/{i}", "KR", "OH", "2020-05-02", "satellite", 0.3, 300, 60 + 5 * i, detector, 0.45, "yes", 58 + 5 * i, 50 + 5 * i])
        return path

    def run_cli(self, *argv: str) -> tuple[int, str]:
        out = io.StringIO()
        with redirect_stdout(out):
            code = us_report.main([*argv, "--out", str(self.dir)])
        return code, out.getvalue()

    def test_report_from_hand_counts_names_detector_drafts_and_the_archive(self):
        code, text = self.run_cli("--app", str(self.write(30)))
        self.assertEqual(code, 0)
        for words in ("lot_vehicles 1", "drafts", "Internal use only", "Threshold 0.45"):
            self.assertIn(words, text)
        saved = json.loads((self.dir / "us-validation.json").read_text())
        self.assertEqual(saved["detector"], "lot_vehicles 1")
        self.assertTrue(saved["barsAreDrafts"])

    def test_too_few_labels_end_with_a_refusal(self):
        code, text = self.run_cli("--app", str(self.write(4)))
        self.assertEqual(code, 1)
        self.assertIn("No figure", text)

    def test_two_detectors_are_not_mixed(self):
        path = self.write(3)
        path.write_text(path.read_text().replace("lot_vehicles 1", "other 2", 1))
        with self.assertRaisesRegex(SystemExit, "cannot be mixed"):
            self.run_cli("--app", str(path))

    def test_labelled_tiles_bring_counts_from_the_app_and_matches_from_the_tiles(self):
        meta = self.dir / "tile_meta.csv"
        sites = [f"OH-osmw{i}" for i in range(13)] + ["OH-osmw99"]
        meta.write_text("tile,native_gsd_m,captured\n" + "".join(f"{s}__0_0.jpg,0.3,2023-07-11\n" for s in sites[:-1]))
        bench = {"model": "lot_vehicles", "version": "9", "mosaic": {"perSite": {s: {"expected": 50, "predicted": {"0.5": 48}} for s in sites}}}
        tiles = {"weightsSha256": "ab", "perSite": {s: {"expected": 52, "predicted": {"0.5": 50}, "matched": {"0.5": 45}} for s in sites}}
        for name, data in (("bench", bench), ("tiles", tiles)):
            (self.dir / f"{name}.json").write_text(json.dumps(data))
        code, _ = self.run_cli("--benchmark", str(self.dir / "bench.json"), "--tiles", str(self.dir / "tiles.json"), "--tile-meta", str(meta))
        self.assertEqual(code, 0)
        found = json.loads((self.dir / "us-validation.json").read_text())["sources"]["orthophoto"]["all"]
        self.assertEqual(found["sites"], 13)  # the site without metadata enters nothing
        self.assertEqual((found["relativeBias"]["value"], found["precision"]["value"]), (-0.04, 0.9))
        self.assertAlmostEqual(found["recall"]["value"], 45 / 52, 3)

    def test_the_app_writes_the_columns_this_script_reads(self):
        code = (Path(__file__).resolve().parents[2] / "desktop-app" / "src" / "shared" / "count-validation.ts").read_text()
        body = code[code.index("export function validationCsv") :]
        header = body[body.index("const header = [") : body.index("];")]
        self.assertEqual(re.findall(r'"([a-z_]+)"', header), self.COLUMNS[:12])
        self.assertIn("count_${", header)


if __name__ == "__main__":
    unittest.main()
