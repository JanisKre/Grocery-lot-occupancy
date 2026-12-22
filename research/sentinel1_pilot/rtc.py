"""Read Sentinel-1 RTC pixels around a point from the Planetary Computer.

Catalogue: STAC search of the collection `sentinel-1-rtc`. Pixels: HTTP
range requests into the cloud-optimised GeoTIFFs (32-bit float, deflate,
floating-point predictor, 512-pixel tiles), decoded here. Only the tile
rows that are needed are transferred and decoded.

Standard library only. Catalogue answers and pixel windows are cached in
cache/; the products themselves are never stored.
"""

from __future__ import annotations

import array
import hashlib
import itertools
import json
import struct
import sys
import threading
import time
import urllib.error
import urllib.request
import zlib
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
SEARCH = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
TOKEN = "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-rtc"
COLLECTION = "sentinel-1-rtc"
USER_AGENT = "grocery-lot-occupancy-research/0.1 (Sentinel-1 pilot)"
FIRST, LAST = date(2016, 1, 1), date(2026, 9, 30)
HEADER_BYTES = 65536
FIELDS = {
    "include": [
        "id", "properties.datetime", "properties.platform", "properties.sat:orbit_state",
        "properties.sat:relative_orbit", "properties.proj:epsg", "properties.proj:code",
        "assets.vv.href", "assets.vh.href",
    ],
    "exclude": ["links", "geometry", "bbox", "collection", "stac_extensions",
                "stac_version", "type"],
}

_token_lock = threading.Lock()
_token: tuple[str, datetime] | None = None


# ------------------------------------------------------------------------ http


def _open(req: urllib.request.Request, timeout: int = 120) -> bytes:
    last: Exception | None = None
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return res.read()
        except urllib.error.HTTPError as e:
            if e.code in (400, 403, 404, 416):
                raise
            last = e
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            last = e
        time.sleep(2 * 2**attempt)
    raise RuntimeError(f"{req.full_url.split('?')[0]}: {last}")


def token() -> str:
    """Anonymous read token of the collection; renewed before it expires."""
    global _token
    with _token_lock:
        now = datetime.now(timezone.utc)
        if _token is None or _token[1] - now < timedelta(minutes=10):
            raw = _open(urllib.request.Request(TOKEN, headers={"User-Agent": USER_AGENT}))
            answer = json.loads(raw)
            expiry = datetime.fromisoformat(answer["msft:expiry"].replace("Z", "+00:00"))
            _token = (answer["token"], expiry)
        return _token[0]


def get_range(href: str, first: int, last: int) -> bytes:
    for attempt in range(2):
        req = urllib.request.Request(
            f"{href}?{token()}",
            headers={"User-Agent": USER_AGENT, "Range": f"bytes={first}-{last}"},
        )
        try:
            return _open(req)
        except urllib.error.HTTPError as e:
            if e.code != 403 or attempt:
                raise
            global _token
            with _token_lock:
                _token = None  # expired early: fetch a new one
    raise AssertionError


# ------------------------------------------------------------------- catalogue


def search(lat: float, lon: float, year: int) -> list[dict]:
    """Products over the point in one calendar year (cached)."""
    end = min(date(year, 12, 31), LAST)
    body = {
        "collections": [COLLECTION],
        "intersects": {"type": "Point", "coordinates": [lon, lat]},
        "datetime": f"{year}-01-01T00:00:00Z/{end.isoformat()}T23:59:59Z",
        "limit": 1000,
        "fields": FIELDS,
    }
    raw = json.dumps(body, sort_keys=True).encode()
    path = CACHE / "stac" / f"{hashlib.sha1(raw).hexdigest()}.json"
    if path.exists():
        return json.loads(path.read_text())
    req = urllib.request.Request(
        SEARCH, data=raw, headers={"User-Agent": USER_AGENT, "Content-Type": "application/json"})
    features = json.loads(_open(req)).get("features", [])
    if len(features) >= 1000:
        raise RuntimeError("more than 1000 products in a year: page the query")
    out = []
    for f in features:
        p = f["properties"]
        epsg = p.get("proj:epsg") or int(str(p.get("proj:code", "EPSG:0")).split(":")[1])
        out.append({
            "id": f["id"],
            "at": p["datetime"],
            "platform": p.get("platform", "").upper(),
            "state": p.get("sat:orbit_state", ""),
            "orbit": p.get("sat:relative_orbit"),
            "epsg": epsg,
            "vv": f["assets"].get("vv", {}).get("href", ""),
            "vh": f["assets"].get("vh", {}).get("href", ""),
        })
    out.sort(key=lambda r: (r["at"], r["id"]))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out))
    return out


def passes(lat: float, lon: float) -> list[dict]:
    out = []
    for year in range(FIRST.year, LAST.year + 1):
        out += search(lat, lon, year)
    return out


def local_day(at: str, lon: float) -> date:
    """Day at the store when the satellite passed: UTC plus longitude / 15 hours."""
    t = datetime.fromisoformat(at.replace("Z", "+00:00"))
    return (t + timedelta(hours=lon / 15)).date()


# ------------------------------------------------------------------------ tiff


def parse_header(raw: bytes) -> dict:
    """First image directory of a little-endian classic TIFF."""
    if raw[:4] != b"II*\x00":
        raise ValueError("not a little-endian classic TIFF")
    (ifd,) = struct.unpack_from("<I", raw, 4)
    (n,) = struct.unpack_from("<H", raw, ifd)
    sizes = {1: 1, 2: 1, 3: 2, 4: 4, 12: 8, 16: 8}
    codes = {1: "B", 3: "H", 4: "I", 12: "d", 16: "Q"}
    tags: dict[int, tuple] = {}
    for i in range(n):
        tag, typ, count = struct.unpack_from("<HHI", raw, ifd + 2 + 12 * i)
        if typ not in codes:
            continue
        size = sizes[typ] * count
        at = ifd + 2 + 12 * i + 8
        if size > 4:
            (at,) = struct.unpack_from("<I", raw, at)
        if at + size > len(raw):
            raise ValueError(f"tag {tag} lies beyond the header that was read")
        tags[tag] = struct.unpack_from(f"<{count}{codes[typ]}", raw, at)
    h = {
        "width": tags[256][0], "height": tags[257][0], "bits": tags[258][0],
        "compression": tags[259][0], "predictor": tags.get(317, (1,))[0],
        "tile_w": tags[322][0], "tile_h": tags[323][0],
        "offsets": tags[324], "counts": tags[325], "format": tags.get(339, (1,))[0],
        "scale": tags[33550], "tie": tags[33922],
    }
    if (h["bits"], h["compression"], h["predictor"], h["format"]) != (32, 8, 3, 3):
        raise ValueError(f"unexpected encoding: {h['bits']} bits, compression "
                         f"{h['compression']}, predictor {h['predictor']}, format {h['format']}")
    if h["tie"][:3] != (0.0, 0.0, 0.0):
        raise ValueError("tie point is not the upper-left corner")
    h["x0"], h["y0"], h["pixel"] = h["tie"][3], h["tie"][4], h["scale"][0]
    return h


def decode_rows(data: bytes, width: int, rows: range) -> list[array.array]:
    """Rows of a decompressed 32-bit float tile stored with predictor 3.

    The predictor stores a row as four planes of bytes, most significant
    first, each byte as the difference to the byte before it.
    """
    out = []
    step = width * 4
    for r in rows:
        line = bytes(itertools.accumulate(data[r * step:(r + 1) * step],
                                          lambda a, b: (a + b) & 255))
        mixed = bytearray(step)
        for plane in range(4):  # plane 0 is the most significant byte
            mixed[3 - plane::4] = line[plane * width:(plane + 1) * width]
        row = array.array("f")
        row.frombytes(bytes(mixed))
        if sys.byteorder == "big":
            row.byteswap()
        out.append(row)
    return out


def read_tile_rows(href: str, h: dict, tile: int, rows: range) -> list[array.array]:
    """Rows of one tile; transfers only as much of the tile as the rows need."""
    offset, count = h["offsets"][tile], h["counts"][tile]
    need = rows.stop * h["tile_w"] * 4
    if count == 0:  # sparse tile: no data
        return [array.array("f", [float("nan")] * h["tile_w"]) for _ in rows]
    guess = min(count, int(count * (rows.stop / h["tile_h"] * 1.2 + 0.05)) + 4096)
    z = zlib.decompressobj()
    data = z.decompress(get_range(href, offset, offset + guess - 1))
    if len(data) < need and guess < count:
        data += z.decompress(get_range(href, offset + guess, offset + count - 1))
    if len(data) < need:
        raise ValueError("tile is shorter than its rows")
    return decode_rows(data, h["tile_w"], rows)


def header(href: str) -> dict:
    return parse_header(get_range(href, 0, HEADER_BYTES - 1))


def read_window(href: str, h: dict, col0: int, row0: int, cols: int,
                rows: int) -> list[array.array]:
    """Pixels [col0, col0+cols) × [row0, row0+rows) of a product, in scene pixels.

    `h` is the product's header. Values come row by row; pixels outside the
    scene are NaN.
    """
    nan = float("nan")
    grid = [array.array("f", [nan] * cols) for _ in range(rows)]
    tw, th = h["tile_w"], h["tile_h"]
    across = -(-h["width"] // tw)
    c_lo, c_hi = max(col0, 0), min(col0 + cols, h["width"])
    r_lo, r_hi = max(row0, 0), min(row0 + rows, h["height"])
    if c_lo < c_hi and r_lo < r_hi:
        for ty in range(r_lo // th, (r_hi - 1) // th + 1):
            ra, rb = max(r_lo, ty * th), min(r_hi, (ty + 1) * th)
            for tx in range(c_lo // tw, (c_hi - 1) // tw + 1):
                ca, cb = max(c_lo, tx * tw), min(c_hi, (tx + 1) * tw)
                got = read_tile_rows(href, h, ty * across + tx, range(ra - ty * th, rb - ty * th))
                for k, line in enumerate(got):
                    grid[ra - row0 + k][ca - col0:cb - col0] = line[ca - tx * tw:cb - tx * tw]
    return grid
