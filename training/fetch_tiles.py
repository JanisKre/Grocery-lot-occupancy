"""Download aerial-image tiles around store sites for labelling.

    python fetch_tiles.py data/sites.csv      # tiles into data/raw, one row per tile in data/tile_meta.csv
    python fetch_tiles.py --coverage          # what resolution the USGS service holds per state right now

Each 640x640 tile covers TILE_PX * TARGET_GSD_M = 64 ground metres. A site is
rendered as one image and cut into its tiles, so a site costs two requests.

Input CSV columns: `id,lat,lon,state` and optionally `radius_m` (default 80).
`select_sites.py` writes such a file.

Default source: the USGS service "USGSNAIPPlus" (The National Map), public domain.
In the 48 contiguous states it holds NAIP imagery only, one vintage per state:
0.3 m per pixel in NAIP_SHARP_STATES, 0.6 m or 1 m elsewhere, which is too coarse
to count cars. The script therefore asks the service's catalogue for the images
that cover the whole site, takes the newest one that states a resolution of
--max-gsd or better, and renders exactly that image (never a mix of flights), so
resolution and capture date in tile_meta.csv belong to the pixels. A site without
such an image is reported and gets no tiles.

Own source: data/tile_source.toml adds one more tile source for the states the
service cannot serve (fields and an example: README.md, "Imagery"). It is used
first in the states it names.

tile_meta.csv is what every later step knows about a tile: source, image name,
native resolution, capture date, licence, attribution and whether tiles from this
source may go into a published model.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import math
import time
import tomllib
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image

from common import DATA, EARTH_HALF_CIRCUMFERENCE, META_COLUMNS, NAIP_SOURCE, RAW, TARGET_GSD_M, TILE_META, TILE_PX, lonlat_to_3857, mercator_scale
from reviewers.base import ReviewerError, check_url

USGS_URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer"
USGS = {
    "name": NAIP_SOURCE,
    "licence": "Public domain (USGS/USDA)",
    "licence_url": "https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map",
    "attribution": "USGS, USDA, The National Map: Orthoimagery",
    "publishable": True,
}
# States whose NAIP images in the service have 0.3 m per pixel (year of the vintage),
# read from the service's catalogue on 2026-12-22. `--coverage` prints today's table.
NAIP_SHARP_STATES = {
    "AR": 2023, "AZ": 2023, "CT": 2023, "DE": 2023, "FL": 2022, "IA": 2023, "KS": 2023, "LA": 2023,
    "MA": 2023, "MD": 2023, "NH": 2023, "NJ": 2023, "OH": 2023, "OR": 2022, "RI": 2023, "VT": 2023,
}  # fmt: skip
# Coarser images are refused: the study counts on images of 0.35 m or better (research/SPECIFICATION.md).
MAX_GSD_M = 0.35
OWN_SOURCE = DATA / "tile_source.toml"
OWN_FIELDS = ("name", "kind", "url", "native_gsd_m", "captured", "licence", "licence_url", "attribution", "publishable", "states")
MAX_IMAGE_PX = 4000  # largest image the USGS service renders in one request
USER_AGENT = "aerial-tile-fetch/1.0"


class NoImage(RuntimeError):
    """The source has no usable image for a site."""


def http_get(url: str) -> tuple[bytes, str]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as res:
        return res.read(), res.headers.get("Content-Type", "")


def http_image(url: str) -> Image.Image:
    body, ctype = http_get(url)
    if "image" not in ctype:
        raise RuntimeError(f"service returned {ctype}: {body[:200]!r}")
    return Image.open(io.BytesIO(body)).convert("RGB")


def http_json(url: str) -> dict:
    data = json.loads(http_get(url)[0])
    if "error" in data:
        raise RuntimeError(f"service error: {data['error'].get('message')}")
    return data


# --- USGS ---------------------------------------------------------------------------


def covers(ring: list[list[float]], bbox: tuple[float, float, float, float]) -> bool:
    """Whether all four corners of a bbox lie inside an image footprint (one ring)."""

    def inside(x: float, y: float) -> bool:
        hit = False
        for (xi, yi), (xj, yj) in zip(ring, ring[1:] + ring[:1]):
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                hit = not hit
        return hit

    return all(inside(x, y) for x in (bbox[0], bbox[2]) for y in (bbox[1], bbox[3]))


def pick_image(features: list[dict], bbox: tuple[float, float, float, float], max_gsd: float) -> dict:
    """The newest catalogue image that covers the whole site at max_gsd or better.
    Images that do not state resolution or capture date are never used."""
    known, usable = [], []
    for f in features:
        a = f["attributes"]
        if not covers(f["geometry"]["rings"][0], bbox):
            continue
        gsd, date = a.get("resolution_value"), a.get("acquisition_date")
        if gsd is None or a.get("resolution_units") != "METER" or date is None:
            continue
        known.append(gsd)
        if gsd <= max_gsd:
            usable.append(a)
    if not usable:
        found = f"best image here has {min(known):g} m per pixel" if known else "no single image with stated resolution and date covers the site"
        raise NoImage(f"{found}, needed {max_gsd:g} m")
    return max(usable, key=lambda a: (a["acquisition_date"], -a["resolution_value"], a["OBJECTID"]))


def usgs_image(bbox: tuple[float, float, float, float], px: int, max_gsd: float) -> tuple[Image.Image, dict]:
    box = ",".join(f"{v:.3f}" for v in bbox)
    query = {
        "where": "Category=1",  # single images, not the service's overviews
        "geometry": box,
        "geometryType": "esriGeometryEnvelope",
        "inSR": 3857,
        "outSR": 3857,
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "OBJECTID,Name,State,acquisition_date,resolution_value,resolution_units",
        "returnGeometry": "true",
        "f": "json",
    }
    image = pick_image(http_json(f"{USGS_URL}/query?{urllib.parse.urlencode(query)}").get("features", []), bbox, max_gsd)
    export = {
        "bbox": box,
        "bboxSR": 3857,
        "imageSR": 3857,
        "size": f"{px},{px}",
        "format": "jpg",
        "bandIds": "0,1,2",
        "interpolation": "RSP_CubicConvolution",
        "mosaicRule": json.dumps({"mosaicMethod": "esriMosaicLockRaster", "lockRasterIds": [image["OBJECTID"]]}),
        "f": "image",
    }
    captured = dt.datetime.fromtimestamp(image["acquisition_date"] / 1000, dt.timezone.utc).date().isoformat()
    meta = {**source_meta(USGS), "image": image["Name"], "native_gsd_m": image["resolution_value"], "captured": captured}
    return http_image(f"{USGS_URL}/exportImage?{urllib.parse.urlencode(export)}"), meta


def coverage() -> list[tuple[str, float | None, int, int]]:
    """(state, metres per pixel, year, images) from the service's catalogue."""
    rows = []
    stat = json.dumps([{"statisticType": "count", "onStatisticField": "OBJECTID", "outStatisticFieldName": "n"}])
    for half in ("State<'MO'", "State>='MO'"):  # the service returns at most 50 groups per answer
        q = {"where": f"Category=1 AND {half}", "groupByFieldsForStatistics": "State,resolution_value,Year", "outStatistics": stat, "f": "json"}
        for f in http_json(f"{USGS_URL}/query?{urllib.parse.urlencode(q)}").get("features", []):
            a = f["attributes"]
            rows.append((a["State"], a["resolution_value"], a["Year"], a["n"]))
    return sorted(rows, key=lambda r: (r[0], r[1] or 99))


# --- the user's own source --------------------------------------------------------------


def own_source(path: Path = OWN_SOURCE) -> dict | None:
    """data/tile_source.toml, checked; None without the file."""
    if not path.exists():
        return None
    cfg = tomllib.loads(path.read_text(encoding="utf-8"))
    missing = [k for k in OWN_FIELDS if k not in cfg]
    if missing:
        raise SystemExit(f"{path.name}: missing {', '.join(missing)}")
    if cfg["kind"] not in ("wms", "arcgis", "xyz"):
        raise SystemExit(f"{path.name}: kind must be wms, arcgis or xyz")
    needs = {"wms": "layer", "xyz": "zoom"}.get(cfg["kind"])
    if needs and needs not in cfg:
        raise SystemExit(f"{path.name}: kind {cfg['kind']} needs {needs}")
    if not isinstance(cfg["publishable"], bool) or not isinstance(cfg["states"], list) or not cfg["states"]:
        raise SystemExit(f"{path.name}: publishable must be true or false, states a list such as [\"NC\"]")
    try:
        cfg["url"] = check_url(cfg["url"])
    except ReviewerError as err:
        raise SystemExit(f"{path.name}: {err}") from None
    return cfg


def source_meta(source: dict) -> dict:
    return {
        "source": source["name"],
        "licence": source["licence"],
        "licence_url": source["licence_url"],
        "attribution": source["attribution"],
        "publishable": "yes" if source["publishable"] else "no",
    }


def own_image(source: dict, bbox: tuple[float, float, float, float], px: int, max_gsd: float) -> tuple[Image.Image, dict]:
    if source["native_gsd_m"] > max_gsd:
        raise NoImage(f"{source['name']} has {source['native_gsd_m']:g} m per pixel, needed {max_gsd:g} m")
    box = ",".join(f"{v:.3f}" for v in bbox)
    url = source["url"]
    join = "&" if "?" in url else "?"
    if source["kind"] == "xyz":
        img = xyz_image(url, int(source["zoom"]), bbox, px)
    elif source["kind"] == "arcgis":
        q = {"bbox": box, "bboxSR": 3857, "imageSR": 3857, "size": f"{px},{px}", "format": "jpg", "f": "image"}
        img = http_image(f"{url}/exportImage?{urllib.parse.urlencode(q)}")
    else:
        q = {
            "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": source["layer"], "STYLES": "",
            "CRS": "EPSG:3857", "BBOX": box, "WIDTH": px, "HEIGHT": px, "FORMAT": "image/jpeg",
        }  # fmt: skip
        img = http_image(url + join + urllib.parse.urlencode(q))
    return img, {**source_meta(source), "image": str(source.get("layer", "")), "native_gsd_m": source["native_gsd_m"], "captured": str(source["captured"])}


def xyz_image(template: str, z: int, bbox: tuple[float, float, float, float], px: int) -> Image.Image:
    """Stitches the 256 px map tiles covering an EPSG:3857 bbox and resamples to px."""
    size = 2 * EARTH_HALF_CIRCUMFERENCE / 2**z  # tile edge in 3857 units
    to_px = lambda x, y: ((x + EARTH_HALF_CIRCUMFERENCE) / size * 256, (EARTH_HALF_CIRCUMFERENCE - y) / size * 256)  # noqa: E731
    left, top = to_px(bbox[0], bbox[3])
    right, bottom = to_px(bbox[2], bbox[1])
    tx0, ty0, tx1, ty1 = int(left // 256), int(top // 256), int(right // 256), int(bottom // 256)
    canvas = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            canvas.paste(http_image(template.format(z=z, x=tx, y=ty)), ((tx - tx0) * 256, (ty - ty0) * 256))
    crop = (left - tx0 * 256, top - ty0 * 256, right - tx0 * 256, bottom - ty0 * 256)
    return canvas.resize((px, px), Image.BICUBIC, box=crop)


# --- sites --------------------------------------------------------------------------------


def imagery_states() -> set[str]:
    """States with a source sharp enough to count cars; select_sites.py picks sites only there."""
    own = own_source()
    return set(NAIP_SHARP_STATES) | (set(own["states"]) if own else set())


def site_grid(lat: float, lon: float, radius: float) -> tuple[int, tuple[float, float, float, float]]:
    """Tiles per side and the EPSG:3857 bbox of a site's tile grid."""
    tile_m = TILE_PX * TARGET_GSD_M  # ground metres per tile edge
    n = max(1, math.ceil(2 * radius / tile_m))
    cx, cy = lonlat_to_3857(lon, lat)
    half = n * tile_m * mercator_scale(lat) / 2
    return n, (cx - half, cy - half, cx + half, cy + half)


def blank(tile: Image.Image) -> bool:
    """No-data areas come back as a single colour."""
    return all(hi - lo <= 2 for lo, hi in tile.getextrema())


def site_id(row: dict) -> str:
    return f"{row['state']}-{row['id']}".replace("__", "_").replace("/", "-")


def fetch_site(row: dict, own: dict | None, radius: float, max_gsd: float, out: Path) -> tuple[int, dict]:
    """Loads one site and writes its tiles and their metadata; (tiles per side, metadata)."""
    n, bbox = site_grid(float(row["lat"]), float(row["lon"]), float(row.get("radius_m") or radius))
    if n * TILE_PX > MAX_IMAGE_PX:
        raise NoImage(f"radius too large: at most {MAX_IMAGE_PX // TILE_PX} tiles per side")
    use_own = own is not None and row["state"] in own["states"]
    img, meta = own_image(own, bbox, n * TILE_PX, max_gsd) if use_own else usgs_image(bbox, n * TILE_PX, max_gsd)
    tiles = {(r, c): img.crop((c * TILE_PX, r * TILE_PX, (c + 1) * TILE_PX, (r + 1) * TILE_PX)) for r in range(n) for c in range(n)}
    if any(blank(t) for t in tiles.values()):
        raise NoImage("part of the site has no image data")
    sid = site_id(row)
    rows = []
    for (r, c), tile in tiles.items():
        path = out / f"{sid}__{r}_{c}.jpg"
        if path.exists():
            continue  # never replace a tile that may already be labelled
        tile.save(path, quality=95)
        rows.append({"tile": path.name, "state": row["state"], "fetched": dt.date.today().isoformat(), **meta})
    append_tile_meta(rows)
    return n, meta


def append_tile_meta(rows: list[dict]) -> None:
    if not rows:
        return
    new = not TILE_META.exists()
    TILE_META.parent.mkdir(parents=True, exist_ok=True)
    with TILE_META.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=META_COLUMNS)
        if new:
            w.writeheader()
        w.writerows(rows)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("sites_csv", nargs="?")
    ap.add_argument("--coverage", action="store_true", help="print the resolution per state from the USGS catalogue and stop")
    ap.add_argument("--radius", type=float, default=80, help="radius in metres when the CSV has none")
    ap.add_argument("--max-gsd", type=float, default=MAX_GSD_M, help="coarsest native resolution in metres per pixel")
    args = ap.parse_args()

    if args.coverage:
        for state, gsd, year, n in coverage():
            print(f"{state}  {f'{gsd:g} m' if gsd else 'not stated':>10}  {year}  {n:6} images")
        return
    if not args.sites_csv:
        ap.error("sites_csv is required")
    own = own_source()
    RAW.mkdir(parents=True, exist_ok=True)
    with open(args.sites_csv, newline="", encoding="utf-8") as f:
        sites = list(csv.DictReader(f))
    loaded = present = 0
    skipped: list[str] = []
    for i, row in enumerate(sites, 1):
        sid = site_id(row)
        n, _ = site_grid(float(row["lat"]), float(row["lon"]), float(row.get("radius_m") or args.radius))
        if all((RAW / f"{sid}__{r}_{c}.jpg").exists() for r in range(n) for c in range(n)):
            present += 1
            continue
        try:
            n, meta = fetch_site(row, own, args.radius, args.max_gsd, RAW)
            loaded += 1
            print(f"[{i}/{len(sites)}] {sid}: {n}x{n} tiles, {meta['native_gsd_m']:g} m, {meta['captured']}, {meta['source']}", flush=True)
        except Exception as err:  # noqa: BLE001 — keep going, report per site
            skipped.append(sid)
            print(f"[{i}/{len(sites)}] {sid}: no tiles ({err})", flush=True)
        time.sleep(0.5)  # be polite to a public service
    print(f"{loaded} sites loaded, {present} already there, {len(skipped)} without tiles")
    if sites and not loaded and not present:
        raise SystemExit("no site got tiles: see the reasons above")


if __name__ == "__main__":
    main()
