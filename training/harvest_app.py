"""Add the stores where you found the app's detector wrong to the labelling sites.

    python harvest_app.py                    # → data/sites.csv, then fetch_tiles.py data/sites.csv as usual

When you review an image in the app and leave it out with the reason "miscounted",
the model does badly on that lot: more labels from it help most. This script reads
those stores from the app's database (read-only) and appends their locations to
data/sites.csv. It takes the place only, not the app's image: tiles are always
loaded from an open source by fetch_tiles.py, on another day, with other cars.

Sites added here are picked because the model failed on them, so they go into
training only (data/app_sites.txt; make_dataset.py keeps them out of validation):
in validation they would make every score look worse than it is.

A store from OpenStreetMap keeps its public OSM id. Any other store of yours gets the
id `app<hash>`: its name and address never leave the database, and
release_candidate.py refuses to publish a model trained on it (gate `no-private-sites`).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import sqlite3
from pathlib import Path

from common import APP_DB, APP_SITES, DATA
from fetch_tiles import imagery_states
from select_sites import COLUMNS, RADIUS_LARGE_M, distance_m, position, read_existing, validation_sites

# Same rule as select_sites.py: closer sites share tiles or neighbouring lots.
MIN_DISTANCE_M = 400


def read_miscounted_stores(db: Path) -> list[dict]:
    """Every store with at least one image left out as "miscounted". The only place that
    knows the app's schema (desktop-app/src/main/db/database.ts); it reads:

    * watchlists.id, watchlists.synthetic (0 or 1);
    * stores.watchlist_id, .id, .data: JSON with `lat`, `lon`, `state` (two letters or
      null), `osm` ("way/123", optional), `ticker` (or null) and `chain`
      (desktop-app/src/shared/types/store.ts);
    * scene_reviews.watchlist_id, .store_id, .data: JSON with `excluded`
      (SceneReview in desktop-app/src/shared/image-series.ts).

    Returns rows of `lat, lon, state, osm, ticker, chain`.
    """
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        wrong = {(w, s) for w, s, data in con.execute("SELECT watchlist_id, store_id, data FROM scene_reviews") if json.loads(data).get("excluded") == "miscounted"}
        stores = con.execute("SELECT s.watchlist_id, s.id, s.data FROM stores s JOIN watchlists w ON w.id = s.watchlist_id WHERE w.synthetic = 0 ORDER BY s.rowid")
        found = [json.loads(data) for w, s, data in stores if (w, s) in wrong]
    except sqlite3.OperationalError as err:
        raise SystemExit(f"{db.name} does not have the tables this script reads ({err}): update read_miscounted_stores") from None
    finally:
        con.close()
    keys = ("lat", "lon", "state", "osm", "ticker", "chain")
    return [{k: store.get(k) for k in keys} for store in found]


def site_row(store: dict) -> dict:
    if store["osm"]:
        kind, number = store["osm"].split("/")
        return {**store, "id": f"osm{kind[0]}{number}", "name": store["chain"], "radius_m": RADIUS_LARGE_M}
    digest = hashlib.sha256(f"{store['lat']:.6f}|{store['lon']:.6f}".encode()).hexdigest()[:10]
    return {"id": f"app{digest}", "lat": store["lat"], "lon": store["lon"], "state": store["state"], "radius_m": RADIUS_LARGE_M}


def new_sites(stores: list[dict], existing: list[dict], states: set[str], avoid: list[dict] | None = None) -> tuple[list[dict], dict[str, int]]:
    """Rows to append to sites.csv, and why the other stores were left out."""
    added: list[dict] = []
    skipped = {"without a state that has sharp imagery": 0, f"within {MIN_DISTANCE_M} m of a listed site": 0}
    for store in stores:
        if store["state"] not in states:
            skipped["without a state that has sharp imagery"] += 1
        elif any(distance_m(position(store), position(r)) < MIN_DISTANCE_M for r in [*existing, *added, *(avoid or [])]):
            skipped[f"within {MIN_DISTANCE_M} m of a listed site"] += 1
        else:
            added.append(site_row(store))
    return added, skipped


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default=str(APP_DB))
    args = ap.parse_args()
    db = Path(args.db)
    if not db.exists():
        raise SystemExit(f"app database not found: {db}")
    sites_csv = DATA / "sites.csv"
    existing = read_existing(sites_csv)
    added, skipped = new_sites(read_miscounted_stores(db), existing, imagery_states(), validation_sites())
    if added:
        DATA.mkdir(parents=True, exist_ok=True)
        with sites_csv.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore")
            w.writeheader()
            w.writerows(existing + added)
        with APP_SITES.open("a", encoding="utf-8") as f:
            f.writelines(f"{r['state']}-{r['id']}\n" for r in added)
    print(f"{len(added)} miscounted stores added to {sites_csv}")
    for reason, n in skipped.items():
        print(f"left out {n}: {reason}")


if __name__ == "__main__":
    main()
