"""Reads and writes the label files behind the studio's Labeln tab (studio.py serves it).

A tile's suggestions and your answers live in data/autolabel/<tile>.json. When a tile
is finished, its accepted boxes are written as rotated boxes next to the image
(data/raw/<tile>.json, X-AnyLabeling format, marked `checked`), which make_dataset.py
reads. In audit mode the questions come from data/autolabel-audit/ and the answers are
merged into the labels that exist already.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import re
from pathlib import Path

from tiles import AUTOLABEL, AUTOLABEL_AUDIT, accepted_boxes, box_key, open_questions, read_tile, uncertainty
from common import CLASS_NAMES, RAW, TILE_PX, corrected_labels, site_of, write_json_atomic

STEM = re.compile(r"^[A-Za-z0-9-]+__\d+_\d+$")
DECISIONS = {None, "car", "large_vehicle", "no"}


# --- tile files ------------------------------------------------------------------


def direction(corners: list[list[float]]) -> float:
    (x0, y0), (x1, y1) = corners[0], corners[1]
    return math.atan2(y1 - y0, x1 - x0) % (2 * math.pi)


def provenance(b: dict, weights: str | None = None) -> dict:
    """Who put this box into the labels, kept in the shape's attributes:
    `by` human / auto-sure / reviewer:<id>, the proposing model, and when it was decided."""
    if b.get("origin") == "manual":
        by = b.get("decidedBy") or "human"
    elif b.get("decision") is None:
        by = "auto-sure"
    else:
        by = b.get("decidedBy") or "human"
    out = {"by": by, "origin": b.get("origin", "model")}
    if b.get("origin") != "manual":
        out["proposedBy"] = b.get("proposedBy", "own")
        if weights:
            out["weights"] = Path(weights).parent.parent.name if "/weights/" in weights else Path(weights).name
        if b.get("support") is not None:
            out["secondSupport"] = b["support"]
    if b.get("decidedAt"):
        out["at"] = b["decidedAt"]
    return out


def shape(cls: int, corners: list[list[float]], attributes: dict | None = None) -> dict:
    return {
        "label": CLASS_NAMES[cls],
        "score": None,
        "points": [[float(x), float(y)] for x, y in corners],
        "group_id": None,
        "description": "",
        "difficult": False,
        "shape_type": "rotation",
        "flags": {},
        "attributes": attributes or {},
        "kie_linking": [],
        "direction": direction(corners),
    }


def write_labels(stem: str, tile: dict, audit: bool) -> None:
    """Writes the accepted boxes as the tile's labels, marked `checked`.

    Audit: your existing shapes stay; confirmed missing vehicles are appended,
    labels you rejected are dropped, a class you changed is updated."""
    path = RAW / f"{stem}.json"
    new_shapes = [shape(b["cls"], b["corners"], provenance(b, tile.get("weights"))) for b in accepted_boxes(tile) if b.get("origin") != "label"]
    if audit:
        data = json.loads(path.read_text())
        shapes = [s for s in data.get("shapes", []) if s.get("shape_type") == "rotation" and len(s.get("points", [])) == 4]
        others = [s for s in data.get("shapes", []) if s not in shapes]
        drop, relabel = set(), {}
        for b in tile["boxes"]:
            if b.get("origin") == "label" and b.get("decision"):
                if b["decision"] == "no":
                    drop.add(b["labelIndex"])
                else:
                    relabel[b["labelIndex"]] = b["decision"]
        kept = []
        for i, s in enumerate(shapes):  # same order as corrected_labels, so labelIndex lines up
            if i in drop:
                continue
            if i in relabel:
                s = {**s, "label": relabel[i]}
            kept.append(s)
        data["shapes"] = others + kept + new_shapes
    else:
        data = {
            "version": "4.1.0",
            "flags": {},
            "checked": True,
            "shapes": new_shapes,
            "imagePath": f"{stem}.jpg",
            "imageData": None,
            "imageHeight": TILE_PX,
            "imageWidth": TILE_PX,
            "description": "",
        }
    data["checked"] = True
    if audit:
        data["auditMerged"] = dt.datetime.now().isoformat(timespec="seconds")
    write_json_atomic(path, data, indent=2)
    if audit:
        sync_label_sidecar(stem, data)


def sync_label_sidecar(stem: str, data: dict) -> None:
    """After an audit merge the tile's labels are the shapes in data/raw, not what the
    Labeln tab's sidecar (data/autolabel/<stem>.json) remembers. Without this, editing the
    tile there again would rewrite the labels from the stale sidecar and silently undo the
    audit. The sidecar's boxes become the merged labels, as decided boxes."""
    path = AUTOLABEL / f"{stem}.json"
    if not path.exists():
        return
    tile = read_tile(path)
    names = {n: i for i, n in CLASS_NAMES.items()}
    boxes = []
    for s in data.get("shapes", []):
        if s.get("shape_type") != "rotation" or len(s.get("points", [])) != 4 or s.get("label") not in names:
            continue
        attrs = s.get("attributes") or {}
        boxes.append(
            {
                "cls": names[s["label"]],
                "corners": [[float(x), float(y)] for x, y in s["points"]],
                "origin": "manual",
                "bucket": "manual",
                "decision": s["label"],
                "decidedBy": attrs.get("by", "audit"),
                "decidedAt": attrs.get("at"),
                "score": 1.0,
                "votes": 0,
            }
        )
    for i, b in enumerate(boxes):
        b["id"] = i
    tile["boxes"] = boxes
    tile["auditMerged"] = data["auditMerged"]
    write_json_atomic(path, tile)


class TileError(ValueError):
    """A save the server refuses; `code` is stable so a UI can explain it in its own words."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def validate_boxes(boxes: object) -> list[dict]:
    """The page sends the whole box list back; accept only well-formed boxes."""
    if not isinstance(boxes, list) or len(boxes) > 2000:
        raise TileError("boxes_invalid", "boxes must be a list")
    out = []
    for b in boxes:
        if not isinstance(b, dict):
            raise TileError("boxes_invalid", "box must be an object")
        corners = b.get("corners")
        if (
            not isinstance(corners, list)
            or len(corners) != 4
            or not all(isinstance(p, list) and len(p) == 2 and all(isinstance(v, (int, float)) and -TILE_PX <= v <= 2 * TILE_PX for v in p) for p in corners)
        ):
            raise TileError("box_outside_tile", "corners must be 4 points inside the tile")
        if b.get("cls") not in CLASS_NAMES or b.get("decision") not in DECISIONS:
            raise TileError("boxes_invalid", "bad class or decision")
        if b.get("origin") not in ("model", "manual", "label"):
            raise TileError("boxes_invalid", "bad origin")
        if b["origin"] == "label" and not (isinstance(b.get("labelIndex"), int) and b["labelIndex"] >= 0):
            raise TileError("boxes_invalid", "label box without labelIndex")
        out.append(b)
    return out


def mark_human_decisions(before: list[dict], after: list[dict]) -> None:
    """A decision the page changed is yours: `decidedBy: human` and the time. The page
    sends back whatever `decidedBy` it loaded, so an earlier reviewer's
    name would otherwise stay on a box you overruled."""
    old = {(b.get("origin"), b.get("labelIndex"), box_key(b["corners"])): b for b in before}
    stamp = dt.datetime.now().isoformat(timespec="seconds")
    for b in after:
        prev = old.get((b.get("origin"), b.get("labelIndex"), box_key(b["corners"])))
        if prev is None:
            if b.get("origin") == "manual":
                b["decidedBy"], b["decidedAt"] = "human", b.get("decidedAt") or stamp
            continue
        if b.get("decision") != prev.get("decision"):
            b["decidedBy"], b["decidedAt"] = "human", stamp


def finalize(boxes: list[dict]) -> list[dict]:
    """Finishing a tile: unanswered model suggestions count as "no". An unanswered audit
    question about one of your labels keeps the label (decision stays None, so
    write_labels leaves it alone): a question you skipped is not a rejection."""
    out = []
    for b in boxes:
        unanswered = b.get("decision") is None and b.get("origin") == "model" and b.get("bucket") in ("check", "candidate")
        out.append({**b, "decision": "no"} if unanswered else b)
    return out


class Store:
    def __init__(self, audit: bool):
        self.audit = audit
        self.dir = AUTOLABEL_AUDIT if audit else AUTOLABEL

    def stems(self) -> list[str]:
        return sorted(p.stem for p in self.dir.glob("*.json") if STEM.fullmatch(p.stem))

    def lookup(self, requested: str) -> str | None:
        """The tile name as found on disk, never the requested text itself: paths are
        only ever built from names this server listed (no path injection)."""
        return {stem: stem for stem in self.stems()}.get(requested)

    def summary(self) -> dict:
        tiles = []
        for stem in self.stems():
            tile = read_tile(self.dir / f"{stem}.json")
            tiles.append({"stem": stem, "site": site_of(Path(stem)), "questions": len(open_questions(tile)), "done": bool(tile.get("done")), "uncertainty": uncertainty(tile)})
        return {"mode": "audit" if self.audit else "label", "tiles": tiles, "classes": CLASS_NAMES}

    def tile(self, stem: str) -> dict:
        tile = read_tile(self.dir / f"{stem}.json")
        if self.audit:
            asked = {b["labelIndex"] for b in tile["boxes"] if b.get("origin") == "label"}
            tile["existing"] = [
                {"cls": c, "corners": [list(p) for p in pts]}
                for i, (c, pts) in enumerate(corrected_labels(RAW / f"{stem}.jpg"))
                if i not in asked
            ]
        return tile

    def save(self, stem: str, boxes: list[dict], done: bool) -> dict:
        """Stores the page's boxes. `done` finishes the tile; a draft (done=False) of a tile
        that is already finished keeps it finished and rewrites its labels, so editing a
        finished tile never silently reopens it (and a late draft cannot undo a finish).
        Returns the tile's state as stored: {"done", "questions"}."""
        path = self.dir / f"{stem}.json"
        tile = read_tile(path)
        if tile.get("done") and self.audit:
            raise TileError("audit_merged", "audit tile already merged")
        mark_human_decisions(tile.get("boxes", []), boxes)
        done = done or bool(tile.get("done"))
        if done:
            boxes = finalize(boxes)
        for i, b in enumerate(boxes):
            b["id"] = i
            b.setdefault("bucket", "manual" if b["origin"] == "manual" else "check")
            if b["origin"] == "manual":
                b.setdefault("score", 1.0)
                b.setdefault("votes", 0)
        tile["boxes"] = boxes
        tile["done"] = done
        write_json_atomic(path, tile)
        if done:
            write_labels(stem, tile, self.audit)
        return {"done": done, "questions": len(open_questions(tile)) if not done else 0}
