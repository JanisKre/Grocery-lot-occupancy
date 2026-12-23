"""Shared helpers for the vehicle-detector training pipeline.

Conventions used by every script:

* Tiles are 640x640 RGB JPEGs at TARGET_GSD_M ground resolution, matching the
  app, which resamples imagery to the model's `gsdM` before inference.
* Tile filenames start with the site id (`<site>__<row>_<col>.jpg`) so splits
  can be made per site, never per tile (neighbouring tiles share vehicles).
* Your labels live in a JSON file next to each tile (data/raw/<tile>.json, the
  X-AnyLabeling format: rotated boxes plus a `checked` flag). make_dataset.py
  converts them to the Ultralytics YOLO-OBB text format:
  `class x1 y1 x2 y2 x3 y3 x4 y4` with corners normalised to [0, 1].
* data/tile_meta.csv says for every tile where its pixels come from
  (fetch_tiles.py writes it).
"""

from __future__ import annotations

import csv
import json
import math
import os
from collections import defaultdict
from pathlib import Path

TILE_PX = 640
TARGET_GSD_M = 0.10

# Model classes. The app maps them to its vehicle classes via the manifest.
CLASS_NAMES = {0: "car", 1: "large_vehicle"}

ROOT = Path(__file__).resolve().parent
# TRAINING_DATA_DIR points every script at another data folder (a sandbox copy
# for trying the studio without touching the real labels).
DATA = Path(os.environ["TRAINING_DATA_DIR"]).resolve() if os.environ.get("TRAINING_DATA_DIR") else ROOT / "data"

# The app's userData/models on macOS: export.py --install and studio.py put models here.
# TRAINING_APP_MODELS_DIR overrides it, so a sandbox never replaces the app's model.
# The folder is the productName in desktop-app/package.json (checked in tests/test_studio.py).
APP_MODELS_DIR = (
    Path(os.environ["TRAINING_APP_MODELS_DIR"]).resolve()
    if os.environ.get("TRAINING_APP_MODELS_DIR")
    else Path.home() / "Library" / "Application Support" / "Grocery Lot Occupancy" / "models"
)
APP_MODELS_OVERRIDDEN = bool(os.environ.get("TRAINING_APP_MODELS_DIR"))
# The app's database (read by harvest_app.py); it lives next to the models folder.
APP_DB = APP_MODELS_DIR.parent / "lot-occupancy.db"

# Sandbox: with TRAINING_DATA_DIR set, everything a script writes stays in that
# folder: runs/, export/ and dataset.yaml go inside it instead of training/.
# Without the variable the layout is unchanged (training/runs, training/export,
# training/dataset.yaml).
SANDBOX = bool(os.environ.get("TRAINING_DATA_DIR"))
WORK = DATA if SANDBOX else ROOT
RUNS = WORK / "runs"
EXPORT = WORK / "export"
DATASET_YAML = WORK / "dataset.yaml"
# Test sites: never trained on, never used to pick a threshold or a checkpoint.
# Kept outside data/dataset so rebuilding the dataset cannot move them.
TEST_SITES = DATA / "test_sites.txt"
# Validation sites: the canonical list, also outside data/dataset, so a dataset build
# that fails half-way can never make the next build draw a fresh split.
VAL_SITES = DATA / "val_sites.txt"
# Sites harvested from the app because the model miscounted them (harvest_app.py): they
# go into training only, since in validation they would bias the scores.
APP_SITES = DATA / "app_sites.txt"
# A data folder holding this file is a blind labelling folder (gold.py): no model
# suggestions may be written into it.
BLIND_MARKER = DATA / "BLIND"
# The US validation set (us_plan.py): a labelling folder of its own, never part of a dataset
# build. Later training sites keep their distance from its plan.
VALIDATION_US = DATA if (DATA / "plan.json").exists() else DATA / "validation-us"


def test_sites() -> set[str]:
    return set(TEST_SITES.read_text().split()) if TEST_SITES.exists() else set()


def val_sites() -> set[str]:
    return set(VAL_SITES.read_text().split()) if VAL_SITES.exists() else set()


def train_only_sites() -> set[str]:
    return set(APP_SITES.read_text().split()) if APP_SITES.exists() else set()


def write_text_atomic(path: Path, text: str) -> None:
    """Writes through a unique temporary file and a rename: a crash or a parallel reader
    never sees half a label file."""
    import tempfile

    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise


def write_json_atomic(path: Path, data, indent: int = 1) -> None:
    write_text_atomic(path, json.dumps(data, indent=indent))


def sha256_file(path: Path) -> str:
    import hashlib

    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def blind_folder() -> bool:
    return BLIND_MARKER.exists()


def base_weight_dirs() -> list[Path]:
    """Where DOTA start weights (yolo*-obb.pt) are looked up: the work folder first,
    then training/ (read only, so a sandbox can reuse weights downloaded there)."""
    return [WORK] if WORK == ROOT else [WORK, ROOT]


def find_base_weights(name: str) -> Path | None:
    return next((d / name for d in base_weight_dirs() if (d / name).is_file()), None)


RAW = DATA / "raw"


def tile_checked(image: Path) -> bool:
    """Whether the tile is finished (`"checked": true` in its JSON)."""
    try:
        return json.loads(image.with_suffix(".json").read_text()).get("checked") is True
    except (FileNotFoundError, ValueError):
        return False


def tiles_by_site() -> dict[str, list[Path]]:
    sites: dict[str, list[Path]] = defaultdict(list)
    for image in sorted(RAW.glob("*.jpg")):
        sites[site_of(image)].append(image)
    return sites


def reviewed_sites() -> set[str]:
    """Sites whose tiles are all finished. Only these enter the dataset, and new
    suggestions never touch them."""
    return {site for site, tiles in tiles_by_site().items() if all(tile_checked(t) for t in tiles)}


def corrected_labels(image: Path) -> list[tuple[int, list[tuple[float, float]]]]:
    """Your labels for a tile: (class id, 4 pixel corners). Corners outside the tile
    (vehicles cut off at its edge) are kept; write_obb_labels clips them."""
    shapes = json.loads(image.with_suffix(".json").read_text()).get("shapes", [])
    ids = {name: i for i, name in CLASS_NAMES.items()}
    rows = []
    for shape in shapes:
        points = shape.get("points", [])
        if shape.get("shape_type") != "rotation" or len(points) != 4:
            raise SystemExit(f"{image.name}: a '{shape.get('label')}' shape is not a rotated box")
        if shape.get("label") not in ids:
            raise SystemExit(f"{image.name}: unknown class '{shape.get('label')}' (expected {', '.join(ids)})")
        rows.append((ids[shape["label"]], [(float(x), float(y)) for x, y in points]))
    return rows


def site_of(path: Path) -> str:
    """Site id encoded in a tile filename (`<site>__<row>_<col>.jpg`)."""
    return path.stem.split("__", 1)[0]


# --- where a tile's pixels come from (written by fetch_tiles.py) --------------------------

TILE_META = DATA / "tile_meta.csv"
NAIP_SOURCE = "USGS The National Map, NAIP"  # `source` of the default imagery
META_COLUMNS = [
    "tile", "state", "source", "image", "native_gsd_m", "captured",
    "licence", "licence_url", "attribution", "publishable", "fetched",
]  # fmt: skip
_meta_cache: tuple[int, dict[str, dict]] | None = None


def site_imagery() -> dict[str, dict]:
    """tile_meta.csv by site: one row per site, since all tiles of a site are cut from one image."""
    global _meta_cache
    try:
        stamp = TILE_META.stat().st_mtime_ns
    except FileNotFoundError:
        return {}
    if _meta_cache is None or _meta_cache[0] != stamp:
        with TILE_META.open(newline="", encoding="utf-8") as f:
            _meta_cache = (stamp, {site_of(Path(r["tile"])): r for r in csv.DictReader(f)})
    return _meta_cache[1]


def native_gsd(site: str) -> float | None:
    """Native ground resolution of a site's imagery in metres per pixel, before it was
    rendered at TARGET_GSD_M; None when tile_meta.csv does not know the site."""
    row = site_imagery().get(site)
    return float(row["native_gsd_m"]) if row else None


def write_obb_labels(path: Path, rows: list[tuple[int, list[tuple[float, float]]]], size: int = TILE_PX) -> None:
    """Writes YOLO-OBB labels; corners are pixel coordinates within the tile."""
    lines = []
    for cls, corners in rows:
        coords = " ".join(f"{min(max(x / size, 0.0), 1.0):.6f} {min(max(y / size, 0.0), 1.0):.6f}" for x, y in corners)
        lines.append(f"{cls} {coords}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + ("\n" if lines else ""))


def read_obb_labels(path: Path) -> list[tuple[int, list[float]]]:
    if not path.exists():
        return []
    rows = []
    for line in path.read_text().splitlines():
        parts = line.split()
        if len(parts) == 9:
            rows.append((int(parts[0]), [float(v) for v in parts[1:]]))
    return rows


# --- Web Mercator ------------------------------------------------------------

EARTH_HALF_CIRCUMFERENCE = 20037508.342789244


def lonlat_to_3857(lon: float, lat: float) -> tuple[float, float]:
    x = lon * EARTH_HALF_CIRCUMFERENCE / 180
    y = math.log(math.tan((90 + lat) * math.pi / 360)) * EARTH_HALF_CIRCUMFERENCE / math.pi
    return x, y


def mercator_scale(lat: float) -> float:
    """EPSG:3857 metres per ground metre at a latitude."""
    return 1 / math.cos(math.radians(lat))
