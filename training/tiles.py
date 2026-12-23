"""Autolabel tile files (`data/autolabel*/<tile>.json`): paths and the rules that turn
their boxes into labels. Kept free of torch/ultralytics so review.py and studio.py
start instantly; autolabel.py writes these files."""

from __future__ import annotations

import json
from pathlib import Path

from common import DATA

AUTOLABEL = DATA / "autolabel"
AUTOLABEL_EVAL = DATA / "autolabel-eval"
AUTOLABEL_AUDIT = DATA / "autolabel-audit"
FORMAT_VERSION = 1


def box_key(corners: list[list[float]]) -> tuple[int, int]:
    """Coarse center, to carry decisions over when a tile is labelled again."""
    xs, ys = zip(*corners)
    return round(sum(xs) / 4 / 4), round(sum(ys) / 4 / 4)


def read_tile(path: Path) -> dict:
    return json.loads(path.read_text())


def accepted_boxes(tile: dict) -> list[dict]:
    """Boxes that end up as labels: answered yes, or sure and not rejected."""
    out = []
    for b in tile["boxes"]:
        decision = b.get("decision")
        if decision == "no":
            continue
        if decision in ("car", "large_vehicle") or (decision is None and b["bucket"] == "sure"):
            cls = b["cls"] if decision is None else {"car": 0, "large_vehicle": 1}[decision]
            out.append({**b, "cls": cls})
    return out


def open_questions(tile: dict) -> list[dict]:
    return [b for b in tile["boxes"] if b["bucket"] in ("check", "candidate") and b.get("decision") is None and b.get("origin") != "manual"]


def uncertainty(tile: dict) -> float:
    """How unsure the proposing model is about a tile: every box it proposed adds
    4·s·(1−s) for its score s, which is 1 at a score of 0.5 and 0 at 0 or 1. It reads
    the scores only, not the decisions, so a site keeps its place in the queue while
    it is being labelled (studio.py, label_queue)."""
    total = 0.0
    for b in tile.get("boxes", []):
        score = b.get("score")
        if b.get("origin") == "model" and isinstance(score, (int, float)) and 0 <= score <= 1:
            total += 4 * score * (1 - score)
    return total


def val_sites() -> set[str]:
    from common import val_sites as canonical

    return canonical()
