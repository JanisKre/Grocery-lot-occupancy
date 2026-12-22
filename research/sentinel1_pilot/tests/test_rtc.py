import array
import struct
import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import rtc  # noqa: E402


def encode(rows: list[list[float]]) -> bytes:
    """A tile as GDAL writes it with predictor 3 (before compression)."""
    out = bytearray()
    for row in rows:
        width = len(row)
        big = struct.pack(f">{width}f", *row)
        planes = bytes(big[k * 4 + plane] for plane in range(4) for k in range(width))
        out += bytes((planes[i] - (planes[i - 1] if i else 0)) & 255 for i in range(len(planes)))
    return bytes(out)


def tiff(tags: list[tuple[int, int, tuple]]) -> bytes:
    """A little-endian classic TIFF header with one image directory."""
    codes = {3: "H", 4: "I", 12: "d"}
    ifd = 8
    body = bytearray()
    extra = bytearray()
    extra_at = ifd + 2 + 12 * len(tags) + 4
    for tag, typ, values in tags:
        raw = struct.pack(f"<{len(values)}{codes[typ]}", *values)
        if len(raw) <= 4:
            field = raw.ljust(4, b"\x00")
        else:
            field = struct.pack("<I", extra_at + len(extra))
            extra += raw
        body += struct.pack("<HHI", tag, typ, len(values)) + field
    return b"II*\x00" + struct.pack("<I", ifd) + struct.pack("<H", len(tags)) + bytes(body) \
        + b"\x00" * 4 + bytes(extra)


TAGS = [
    (256, 3, (1000,)), (257, 3, (600,)), (258, 3, (32,)), (259, 3, (8,)), (317, 3, (3,)),
    (322, 3, (512,)), (323, 3, (512,)), (324, 4, (100, 200, 300, 400)),
    (325, 4, (10, 20, 30, 40)), (339, 3, (3,)), (33550, 12, (10.0, 10.0, 0.0)),
    (33922, 12, (0.0, 0.0, 0.0, 258500.0, 4411760.0, 0.0)),
]


class Predictor(unittest.TestCase):
    def test_rows_come_back_exactly(self):
        rows = [[0.0, 0.05, 0.2263, -32768.0, 1.5e-4, 7.25], [3.0, 2.0, 1.0, 0.5, 0.25, 0.125]]
        want = [array.array("f", r) for r in rows]
        self.assertEqual(rtc.decode_rows(encode(rows), 6, range(2)), want)

    def test_only_the_rows_asked_for(self):
        rows = [[float(i + j) for j in range(4)] for i in range(5)]
        got = rtc.decode_rows(encode(rows), 4, range(3, 5))
        self.assertEqual([list(r) for r in got], rows[3:5])


class Header(unittest.TestCase):
    def test_grid_and_tiles(self):
        h = rtc.parse_header(tiff(TAGS))
        self.assertEqual((h["width"], h["height"], h["tile_w"]), (1000, 600, 512))
        self.assertEqual(h["offsets"], (100, 200, 300, 400))
        self.assertEqual((h["x0"], h["y0"], h["pixel"]), (258500.0, 4411760.0, 10.0))

    def test_another_encoding_is_refused(self):
        tags = [(t, y, (1,) if t == 317 else v) for t, y, v in TAGS]
        with self.assertRaises(ValueError):
            rtc.parse_header(tiff(tags))

    def test_a_big_tiff_is_refused(self):
        with self.assertRaises(ValueError):
            rtc.parse_header(b"II+\x00" + b"\x00" * 64)


class LocalDay(unittest.TestCase):
    def test_an_evening_pass_in_the_west_is_the_day_before_in_utc(self):
        # 01:02 UTC over Denver is about 18:00 local solar time of the day before.
        self.assertEqual(rtc.local_day("2024-07-31T01:02:44.502602Z", -104.99), date(2024, 7, 30))
        self.assertEqual(rtc.local_day("2018-09-03T23:47:31Z", -87.9), date(2018, 9, 3))


if __name__ == "__main__":
    unittest.main()
