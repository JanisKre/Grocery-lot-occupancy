"""The reading step with an invented catalogue and reader: no network, no pixel."""

import contextlib
import csv
import io
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import index  # noqa: E402
import panel  # noqa: E402
import read_passes  # noqa: E402

DAYS = [date(2024, 2, 1) + timedelta(12 * k) for k in range(4)]


class ReadPasses(unittest.TestCase):
    def run_main(self, folder: Path, *flags: str, broken: bool = False):
        calls = []

        def measure(store, _masks, products):
            calls.append(products[0]["id"])
            if broken and len(calls) == 2:
                raise ValueError("unreadable")
            return {"product": products[0]["id"], "state": "ascending", "platform": "S1A",
                    "lot_pixels": 200, "roof_pixels": 90, "lot_vv": 0.1, "lot_valid_vv": 1.0,
                    "roof_vv": 0.01, "roof_valid_vv": 1.0}

        cat = {(d, 5): [{"id": f"p{d}"}] for d in DAYS}
        panel.write_json(folder / "cache" / "panel" / "stores.json", {"stores": [
            {"store": "way/1", "ticker": "COST", "group": "panel",
             "passes": [[d.isoformat(), 5] for d in DAYS]}]})
        (folder / "data").mkdir(exist_ok=True)
        with (mock.patch.object(panel, "CACHE", folder / "cache"),
              mock.patch.object(panel, "DATA", folder / "data"),
              mock.patch.object(panel, "catalogue", lambda *_: cat),
              mock.patch.object(read_passes.extract, "WINDOWS", folder / "cache" / "windows"),
              mock.patch.object(read_passes.extract, "measure", measure),
              mock.patch.object(sys, "argv", ["read_passes.py", "panel", "--workers", "1",
                                              *flags]),
              contextlib.redirect_stdout(io.StringIO()) as said):
            read_passes.main()
        return calls, said.getvalue(), folder / "data" / "panel_backscatter.csv"

    def test_reads_nothing_without_start(self):
        with tempfile.TemporaryDirectory() as d:
            calls, said, out = self.run_main(Path(d))
            self.assertEqual(calls, [])
            self.assertFalse(out.exists())
            self.assertIn("GB to transfer", said)

    def test_a_failed_pass_does_not_stop_the_run(self):
        with tempfile.TemporaryDirectory() as d:
            calls, said, out = self.run_main(Path(d), "--start", broken=True)
            self.assertEqual(len(calls), 4)
            self.assertIn("1 failed", said)
            passes = index.read_passes(out)
            self.assertEqual(len(passes), 3)
            self.assertAlmostEqual(passes[0].value("lot_minus_roof"), 10.0)

    def test_limit(self):
        with tempfile.TemporaryDirectory() as d:
            calls, _, out = self.run_main(Path(d), "--start", "--limit", "1")
            self.assertEqual(len(calls), 1)
            with out.open() as f:
                self.assertEqual(len(list(csv.DictReader(f))), 1)


if __name__ == "__main__":
    unittest.main()
