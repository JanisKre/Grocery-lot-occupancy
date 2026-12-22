"""How many distinct, dated images does Esri World Imagery Wayback hold per store?

Port of the app's `waybackSiteHistory(lat, lon, …, full = true)`
(desktop-app/src/main/services/imagery/wayback.service.ts) to plain Python,
so the measurement runs without Electron:

1. For zoom 20 and 19: walk the Wayback releases from the newest, asking the
   tilemap service which release holds the tile a version shows, and continue
   just below that holder. Where the newest release has no tile at the zoom,
   drop one zoom once; where older releases end at the zoom, continue one
   zoom lower (Esri published z20 only from some year on).
2. Ask each holder's metadata service for the image at the store point:
   capture date, resolution, stated accuracy, collection, vendor, sensor.
3. Merge both zooms and reduce to captured scenes: capture date plus vendor
   family, keeping the sharpest copy (`sceneKey`, `distinctScenes` in
   shared/stock-series.ts).

Only metadata is read: no image tile is downloaded and nothing is counted.
Every answer is cached on disk, so a rerun sends no request twice.

Usage:  python3 measure_density.py [--stores data/stores_sample.csv] [--workers 8]
                                   [--out data/scenes.csv] [--status data/store_status.csv]
Output: one row per store and scene (--out), one row per store (--status)
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
CACHE = HERE / "cache" / "http"
USER_AGENT = "grocery-lot-occupancy-research/0.1 (imagery density measurement)"

WAYBACK_CONFIG_URL = (
    "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json"
)
TILEMAP_BASE = (
    "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap"
)
METADATA_HOST = "metadata.maptiles.arcgis.com"
DETECTION_ZOOM = 20
FULL_LIMIT = 200  # WAYBACK_FULL_LIMIT
MAX_STEPS = 200

_limiter = threading.BoundedSemaphore(8)


# --------------------------------------------------------------------------- http


def get_json(url: str) -> object:
    """GET with a disk cache. Published Wayback releases never change."""
    key = hashlib.sha1(url.encode()).hexdigest()
    path = CACHE / key[:2] / f"{key}.json"
    if path.exists():
        return json.loads(path.read_text())
    last: Exception | None = None
    for attempt in range(5):
        try:
            with _limiter:
                req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(req, timeout=60) as res:
                    payload = json.load(res)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(payload))
            return payload
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (400, 404):
                raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e
        time.sleep(2 * 2**attempt)
    raise RuntimeError(f"{url}: {last}")


# ------------------------------------------------------------------ wayback model


@dataclass(frozen=True)
class Release:
    release: int
    published_at: str
    metadata_url: str | None


def load_releases() -> list[Release]:
    raw = get_json(WAYBACK_CONFIG_URL)
    out: list[Release] = []
    for key, entry in raw.items():  # type: ignore[union-attr]
        if not key.isdigit():
            continue
        m = re.search(r"Wayback (\d{4}-\d{2}-\d{2})", entry.get("itemTitle", ""))
        if not m:
            continue
        meta = entry.get("metadataLayerUrl")
        ok = isinstance(meta, str) and urllib.parse.urlparse(meta).hostname == METADATA_HOST
        out.append(Release(int(key), m.group(1), meta.rstrip("/") if ok else None))
    return sorted(out, key=lambda r: (r.published_at, r.release), reverse=True)


def lon2tile(lon: float, z: int) -> int:
    return int((lon + 180) / 360 * 2**z)


def lat2tile(lat: float, z: int) -> int:
    r = math.radians(lat)
    return int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2**z)


def tilemap(release: int, z: int, y: int, x: int) -> tuple[bool, int | None]:
    data = get_json(f"{TILEMAP_BASE}/{release}/{z}/{y}/{x}")
    d = (data.get("data") or [None])[0]  # type: ignore[union-attr]
    s = (data.get("select") or [None])[0]  # type: ignore[union-attr]
    return d == 1, s if isinstance(s, int) else None


def releases_with_local_changes(
    releases: list[Release], lat: float, lon: float, z: int, limit: int
) -> tuple[list[Release], bool, bool, int]:
    """(holders, has_tile, truncated, stopped_at) — releasesWithLocalChanges."""
    index = {r.release: i for i, r in enumerate(releases)}
    x, y = lon2tile(lon, z), lat2tile(lat, z)
    holders: list[Release] = []
    has_tile = False
    i = 0
    step = 0
    while i < len(releases):
        if len(holders) >= limit or step >= MAX_STEPS:
            return holders, has_tile, True, i
        ok, holder = tilemap(releases[i].release, z, y, x)
        if not ok:
            return holders, has_tile, False, i
        has_tile = True
        hi = index.get(holder if holder is not None else releases[i].release)
        if hi is None or hi < i:
            break
        holders.append(releases[hi])
        i = hi + 1
        step += 1
    return holders, has_tile, False, len(releases)


def metadata(release: Release, lat: float, lon: float, zoom: int) -> dict | None:
    if not release.metadata_url:
        return None
    layer = min(13, max(0, 23 - zoom))  # waybackMetadataLayerForZoom
    d = 0.0005
    params = urllib.parse.urlencode(
        {
            "geometry": f"{lon},{lat}",
            "geometryType": "esriGeometryPoint",
            "sr": "4326",
            "layers": f"all:{layer}",
            "tolerance": "0",
            "mapExtent": f"{lon - d},{lat - d},{lon + d},{lat + d}",
            "imageDisplay": "256,256,96",
            "returnGeometry": "false",
            "f": "json",
        }
    )
    try:
        data = get_json(f"{release.metadata_url}/identify?{params}")
    except Exception:
        return None
    for r in data.get("results", []) if isinstance(data, dict) else []:
        if r.get("layerId") == layer and isinstance(r.get("attributes"), dict):
            return r["attributes"]
    return None


def timeline(
    releases: list[Release], lat: float, lon: float, zoom: int
) -> list[tuple[Release, int]]:
    """Holders with the zoom they were found at — waybackTimeline (full)."""
    z = zoom
    holders, has_tile, truncated, stopped = releases_with_local_changes(
        releases, lat, lon, z, FULL_LIMIT
    )
    if not has_tile and z > 0:
        z -= 1
        holders, has_tile, truncated, stopped = releases_with_local_changes(
            releases, lat, lon, z, FULL_LIMIT
        )
    steps = [(r, z) for r in holders]
    if has_tile and not truncated and stopped < len(releases) and len(steps) < FULL_LIMIT:
        older, *_ = releases_with_local_changes(
            releases[stopped:], lat, lon, z - 1, FULL_LIMIT - len(steps)
        )
        steps += [(r, z - 1) for r in older]
    return steps


# ------------------------------------------------------------------------ scenes


def parse_date(value: object) -> str | None:
    m = re.fullmatch(r"(\d{4})(\d{2})(\d{2})", str(value or "").strip())
    if not m:
        return None
    y, mo, d = m.groups()
    if not (1 <= int(mo) <= 12 and 1 <= int(d) <= 31):
        return None
    return f"{y}-{mo}-{d}"


def num(value: object) -> float | None:
    try:
        n = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return n if math.isfinite(n) and n > 0 else None


def text(value: object) -> str:
    s = str(value or "").strip()
    return "" if s.lower() == "null" else s


def family(source: str) -> str:
    """Vendor family of a scene; sceneFamily with US survey sources.

    "Microsoft" stays a family of its own ("microsoft"). It is an orthophoto
    source: all 293 of its scenes in data/scenes.csv name the sensor "UC-G"
    (UltraCam, an aerial camera). desktop-app classes it the same way.
    """
    s = source.lower()
    if re.search(r"vantor|maxar|digitalglobe|worldview|geoeye|quickbird", s):
        return "maxar"
    if re.search(r"airbus|pleiades|pléiades|spot", s):
        return "airbus"
    if re.search(r"usda|naip|fsa", s):
        return "naip"
    if re.search(r"vexcel|nearmap|eagleview|pictometry|hexagon|keystone", s):
        return "aerial-vendor"
    if re.search(r"county|city of|state of|department|gis|ortho|usgs", s):
        return "survey"
    first = re.sub(r"[^a-z0-9 ]", " ", s).split()
    return first[0] if first else "unknown"


def store_scenes(releases: list[Release], store: dict) -> list[dict]:
    lat, lon = float(store["lat"]), float(store["lon"])
    steps: list[tuple[Release, int]] = []
    for zoom in (DETECTION_ZOOM, DETECTION_ZOOM - 1):
        steps += timeline(releases, lat, lon, zoom)
    scenes: dict[str, dict] = {}
    for release, zoom in steps:
        a = metadata(release, lat, lon, zoom)
        if a is None:
            continue
        captured = parse_date(a.get("SRC_DATE"))
        source = text(a.get("NICE_DESC"))
        row = {
            "chain": store["chain"],
            "ticker": store["ticker"],
            "osm": f'{store["osm_type"]}/{store["osm_id"]}',
            "state": store.get("state", ""),
            "lat": lat,
            "lon": lon,
            "captured_at": captured or "",
            "resolution_m": num(a.get("SRC_RES")) or "",
            "accuracy_m": num(a.get("SRC_ACC")) or "",
            "collection": text(a.get("NICE_NAME")),
            "source": source,
            "sensor": text(a.get("SRC_DESC")),
            "family": family(source),
            "zoom": zoom,
            "release": release.release,
            "published_at": release.published_at,
        }
        key = (
            f"{captured}|{row['family']}" if captured else f"release:{release.release}:z{zoom}"
        )
        best = scenes.get(key)
        res = row["resolution_m"] or math.inf
        if best is None or (res, -zoom) < ((best["resolution_m"] or math.inf), -best["zoom"]):
            scenes[key] = row
    return sorted(scenes.values(), key=lambda r: r["captured_at"] or r["published_at"])


# -------------------------------------------------------------------------- main

SCENE_FIELDS = [
    "chain", "ticker", "osm", "state", "lat", "lon", "captured_at", "resolution_m",
    "accuracy_m", "collection", "source", "sensor", "family", "zoom", "release",
    "published_at",
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--stores", default=str(DATA / "stores_sample.csv"))
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--out", default=str(DATA / "scenes.csv"))
    ap.add_argument("--status", default=str(DATA / "store_status.csv"))
    args = ap.parse_args()

    releases = load_releases()
    print(f"{len(releases)} Wayback releases, newest {releases[0].published_at}")
    with open(args.stores, newline="") as f:
        stores = list(csv.DictReader(f))

    rows: list[dict] = []
    status: list[dict] = []
    started = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(store_scenes, releases, s): s for s in stores}
        for n, fut in enumerate(as_completed(futures), 1):
            s = futures[fut]
            osm = f'{s["osm_type"]}/{s["osm_id"]}'
            try:
                scenes = fut.result()
                rows.extend(scenes)
                status.append({"chain": s["chain"], "osm": osm, "ok": 1, "scenes": len(scenes), "error": ""})
            except Exception as e:  # noqa: BLE001 — report, keep going
                status.append({"chain": s["chain"], "osm": osm, "ok": 0, "scenes": 0, "error": str(e)[:200]})
            if n % 10 == 0 or n == len(stores):
                print(f"{n}/{len(stores)} stores, {len(rows)} scenes, {time.time() - started:.0f}s", flush=True)

    rows.sort(key=lambda r: (r["chain"], r["osm"], r["captured_at"]))
    with open(args.out, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=SCENE_FIELDS)
        w.writeheader()
        w.writerows(rows)
    with open(args.status, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["chain", "osm", "ok", "scenes", "error"])
        w.writeheader()
        w.writerows(sorted(status, key=lambda r: (r["chain"], r["osm"])))
    failed = sum(1 for s in status if not s["ok"])
    print(f"done: {len(rows)} scenes at {len(stores) - failed} stores, {failed} failed")


if __name__ == "__main__":
    main()
