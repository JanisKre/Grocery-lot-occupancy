"""Checks of the count and match metrics in evaluate.py.

    cd training && .venv/bin/python -m unittest discover -s tests
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)

try:
    import evaluate  # noqa: E402
except ModuleNotFoundError as e:  # CI installs no torch/ultralytics
    raise unittest.SkipTest(f"evaluate.py needs {e.name}") from None


class CountMetrics(unittest.TestCase):
    expected = {"a": 100, "b": 50, "c": 0}

    def test_mae_bias_and_within(self):
        mae, bias, within = evaluate.count_metrics(self.expected, {"a": 95, "b": 60, "c": 0}, ["a", "b", "c"])
        self.assertAlmostEqual(mae, 5.0)
        self.assertAlmostEqual(bias, 5 / 150)
        self.assertAlmostEqual(within, 2 / 3)  # b is 20 % off; an empty site counts only when nothing is found

    def test_bootstrap_brackets_the_value_and_is_reproducible(self):
        pred = {"a": 90, "b": 52, "c": 1}
        ci = evaluate.bootstrap(self.expected, pred, ["a", "b", "c"], rounds=500)
        mae = evaluate.count_metrics(self.expected, pred, ["a", "b", "c"])[0]
        self.assertLessEqual(ci["mae"][0], mae)
        self.assertGreaterEqual(ci["mae"][1], mae)
        self.assertEqual(ci, evaluate.bootstrap(self.expected, pred, ["a", "b", "c"], rounds=500))


class Matching(unittest.TestCase):
    def test_each_label_is_matched_once_best_score_first(self):
        # Two predictions on label 0, one on label 1 below the IoU floor.
        iou = [[0.9, 0.0], [0.8, 0.1], [0.0, 0.4]]
        self.assertEqual(evaluate.greedy_matches(iou, [0.9, 0.95, 0.9], threshold=0.25), 1)

    def test_threshold_drops_low_scores(self):
        iou = [[0.9, 0.0], [0.0, 0.9]]
        self.assertEqual(evaluate.greedy_matches(iou, [0.9, 0.2], threshold=0.25), 1)
        self.assertEqual(evaluate.greedy_matches(iou, [0.9, 0.2], threshold=0.15), 2)

    def test_precision_recall(self):
        q = evaluate.detection_quality({"a": 10}, {"a": 8}, {"a": 6}, ["a"])
        self.assertEqual((q["precision"], q["recall"]), (0.75, 0.6))


class VehicleClasses(unittest.TestCase):
    names = {0: "plane", 9: "large vehicle", 10: "small vehicle"}

    def test_own_models_count_everything(self):
        self.assertIsNone(evaluate.vehicle_ids(self.names, None, dota=False))

    def test_names_pick_ids_case_insensitively(self):
        self.assertEqual(evaluate.vehicle_ids(self.names, "Small Vehicle, large vehicle", dota=False), {9, 10})

    def test_unknown_name_stops(self):
        with self.assertRaises(SystemExit):
            evaluate.vehicle_ids(self.names, "car", dota=False)


if __name__ == "__main__":
    unittest.main()
