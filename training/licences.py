"""Licences of everything a published model builds on.

release_candidate.py writes these into the model card, passport.py uses the keys for a
model's lineage. The licence and attribution of the imagery itself travel with every
tile in data/tile_meta.csv (fetch_tiles.py writes them), so they are not repeated here.
Not legal advice.
"""

from __future__ import annotations

# Everything a model can inherit through its start weights or training data.
# research_only: may not go into a model published under an open licence.
SOURCES = {
    "us-naip": {
        "name": "USGS The National Map, NAIP aerial images of US retail stores, 0.3 m per pixel",
        "licence": "public domain (USGS/USDA)",
        "research_only": False,
    },
    # Whether these may be published says the `publishable` field of data/tile_source.toml,
    # checked per tile by release_candidate.py (gate `imagery-licences`).
    "own-tiles": {"name": "Aerial images of US retail stores from a user-configured source", "licence": "see NOTICE", "research_only": False},
    "osm-sites": {"name": "Site list from OpenStreetMap", "licence": "ODbL 1.0, © OpenStreetMap contributors", "research_only": False},
    "dota-pretraining": {
        "name": "Ultralytics YOLO OBB start weights, pretrained on DOTA v1",
        "licence": "weights AGPL-3.0 (Ultralytics); DOTA images and annotations: academic use only",
        "research_only": False,  # Ultralytics reads DOTA's terms as binding the dataset, not trained weights: a grey area, stated in the card
    },
    # Only for weights trained elsewhere (`passport.py backfill`); no script here loads these data.
    "vehicle-lots-de": {
        "name": "Open aerial images of vehicle lots in Germany, 0.1 to 0.2 m per pixel",
        "licence": "dl-de/by-2-0, dl-de/zero-2-0 or CC BY 4.0, by state",
        "research_only": False,
    },
    "dlr-3k": {"name": "DLR 3K Munich Vehicle (DLR-MVDA)", "licence": "no licence stated by DLR; research use only", "research_only": True},
}


def research_only(sources: list[str]) -> list[str]:
    return [s for s in sources if SOURCES.get(s, {}).get("research_only")]
