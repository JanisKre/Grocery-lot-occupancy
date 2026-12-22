"""Geometry for the Sentinel-1 pilot: UTM, polygons from OSM, pixels in polygons.

Standard library only.
"""

from __future__ import annotations

import math

A = 6378137.0  # WGS 84
F = 1 / 298.257223563
K0 = 0.9996
PIXEL_M = 10.0

_N = F / (2 - F)
_A = A / (1 + _N) * (1 + _N**2 / 4 + _N**4 / 64)
_ALPHA = (
    _N / 2 - 2 * _N**2 / 3 + 5 * _N**3 / 16,
    13 * _N**2 / 48 - 3 * _N**3 / 5,
    61 * _N**3 / 240,
)
_E = 2 * math.sqrt(_N) / (1 + _N)

Ring = list[tuple[float, float]]


def zone_of(lon: float) -> int:
    return int((lon + 180) // 6) + 1


def utm(lat: float, lon: float, zone: int) -> tuple[float, float]:
    """Easting and northing (northern hemisphere), Krüger series."""
    phi = math.radians(lat)
    lam = math.radians(lon - (zone * 6 - 183))
    t = math.sinh(math.atanh(math.sin(phi)) - _E * math.atanh(_E * math.sin(phi)))
    xi = math.atan2(t, math.cos(lam))
    eta = math.atanh(math.sin(lam) / math.sqrt(1 + t * t))
    e, n = eta, xi
    for j, alpha in enumerate(_ALPHA, start=1):
        e += alpha * math.cos(2 * j * xi) * math.sinh(2 * j * eta)
        n += alpha * math.sin(2 * j * xi) * math.cosh(2 * j * eta)
    return 500000.0 + K0 * _A * e, K0 * _A * n


def ring_area(ring: Ring) -> float:
    """Signed area of a closed ring (shoelace)."""
    s = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        s += x1 * y2 - x2 * y1
    return s / 2


def ring_centroid(ring: Ring) -> tuple[float, float]:
    a = ring_area(ring)
    if abs(a) < 1e-9:
        xs, ys = zip(*ring)
        return sum(xs) / len(xs), sum(ys) / len(ys)
    cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        w = x1 * y2 - x2 * y1
        cx += (x1 + x2) * w
        cy += (y1 + y2) * w
    return cx / (6 * a), cy / (6 * a)


def in_ring(x: float, y: float, ring: Ring) -> bool:
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def in_polygon(x: float, y: float, rings: list[Ring]) -> bool:
    """Even-odd rule over all rings: holes and several outer rings both work."""
    return sum(in_ring(x, y, r) for r in rings) % 2 == 1


def stitch(parts: list[list[tuple[float, float]]]) -> list[Ring]:
    """Closed rings from the member ways of a multipolygon relation."""
    rings: list[Ring] = []
    open_parts = []
    for p in parts:
        if len(p) >= 4 and p[0] == p[-1]:
            rings.append(p)
        elif len(p) >= 2:
            open_parts.append(list(p))
    while open_parts:
        cur = open_parts.pop(0)
        grown = True
        while cur[0] != cur[-1] and grown:
            grown = False
            for i, p in enumerate(open_parts):
                if p[0] == cur[-1]:
                    cur += p[1:]
                elif p[-1] == cur[-1]:
                    cur += p[-2::-1]
                elif p[-1] == cur[0]:
                    cur = p[:-1] + cur
                elif p[0] == cur[0]:
                    cur = p[:0:-1] + cur
                else:
                    continue
                open_parts.pop(i)
                grown = True
                break
        if len(cur) >= 4 and cur[0] == cur[-1]:
            rings.append(cur)
    return rings


def element_rings(el: dict) -> list[list[tuple[float, float]]]:
    """Rings of an Overpass element (`out geom`), as (lon, lat) points."""
    if el["type"] == "way":
        pts = [(g["lon"], g["lat"]) for g in el.get("geometry", [])]
        return [pts] if len(pts) >= 4 and pts[0] == pts[-1] else []
    if el["type"] == "relation":
        parts = [
            [(g["lon"], g["lat"]) for g in m.get("geometry", [])]
            for m in el.get("members", [])
            if m.get("type") == "way" and m.get("role") in ("outer", "inner", "")
        ]
        return stitch(parts)
    return []


def project(rings: list[list[tuple[float, float]]], zone: int) -> list[Ring]:
    return [[utm(lat, lon, zone) for lon, lat in ring] for ring in rings]


def pixels(polygons: list[list[Ring]], x0: float, y0: float, size: float = PIXEL_M,
           excluded: list[list[Ring]] | None = None) -> set[tuple[int, int]]:
    """(column, row) of the pixels whose centre lies in a polygon.

    The grid has its upper-left corner at (x0, y0); rows count downwards.
    Each polygon is a list of rings in the grid's projection.
    """
    out: set[tuple[int, int]] = set()
    for rings in polygons:
        xs = [x for r in rings for x, _ in r]
        ys = [y for r in rings for _, y in r]
        if not xs:
            continue
        c0, c1 = math.floor((min(xs) - x0) / size), math.ceil((max(xs) - x0) / size)
        r0, r1 = math.floor((y0 - max(ys)) / size), math.ceil((y0 - min(ys)) / size)
        for row in range(r0, r1 + 1):
            y = y0 - (row + 0.5) * size
            for col in range(c0, c1 + 1):
                if in_polygon(x0 + (col + 0.5) * size, y, rings):
                    out.add((col, row))
    if excluded:
        for col, row in list(out):
            x, y = x0 + (col + 0.5) * size, y0 - (row + 0.5) * size
            if any(in_polygon(x, y, rings) for rings in excluded):
                out.discard((col, row))
    return out
