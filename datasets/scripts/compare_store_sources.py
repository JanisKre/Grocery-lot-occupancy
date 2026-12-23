#!/usr/bin/env python3
"""How complete is the OpenStreetMap store list? Compare it with two others.

    python3 scripts/compare_store_sources.py

Reads data/retail_stores_us_all.csv (OpenStreetMap) and data/source_chains.csv
(per chain: OSM banners, the name pattern in the SNAP register, the All The
Places run, spiders and brand ids) and compares with

- the USDA historical SNAP retailer register, 2005 to 2025: food retailers
  with authorisation and end date (one ZIP of 24 MB), and
- All The Places (CC0): stores from the chains' own locators. The run is
  pinned per chain, because single runs are often empty or partial. Only the
  chains' files are read out of the 3 GB archives, by byte range.

Both are cached in cache/; a rerun sends no request twice.

Two stores of one chain are the same if they are at most MATCH_M apart; each
store is used once, nearest pairs first.

Writes data/store_source_comparison.csv (counts per chain, no store data) and,
for local use only, cache/compare/: missing_in_osm.csv, osm_unconfirmed.csv
and snap_closed.csv. The SNAP register states no licence, so its rows stay out
of the repository and out of the OpenStreetMap list.

Standard library only.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import re
import sys
import time
import urllib.request
import zipfile
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE = ROOT / "cache"
OUT = CACHE / "compare"
USER_AGENT = "store-list-research/0.1"
SNAP_URL = (
    "https://fns-prod.azureedge.us/sites/default/files/resource-files/"
    "snap-retailer-locator-data2005-2025.zip"
)
SNAP_SHA256 = "872a6f814a63514a1f1b0c4517a90309a9fbb01d97d6e4dbb1e8b20421c08cce"
ATP_URL = "https://alltheplaces-data.openaddresses.io/runs/{run}/output.zip"

MATCH_M = 500.0  # address geocodes against building centres
SENSITIVITY_M = (250.0, 1000.0)
SAME_SITE_M = 100.0  # as in fetch_retail_stores.py
WINDOW_START = date(2017, 1, 1)
TERRITORIES = {"PR", "GU", "VI", "MP", "AS"}
# Counters, fuel stations and depots at a store are not a store.
NOT_A_STORE = re.compile(r"\b(FUEL|GAS|LIQUOR|HOME SHOP|EXPRESS LANE)\b")
STORE_KINDS_SKIPPED = {"fuel"}
DRUG_CHAINS = {"CVS", "WBA", "RAD"}


# ---------------------------------------------------------------- geometry


def metres(a: dict, b: dict) -> float:
    x = math.radians(b["lon"] - a["lon"]) * math.cos(math.radians((a["lat"] + b["lat"]) / 2))
    return 6371008.8 * math.hypot(x, math.radians(b["lat"] - a["lat"]))


class Grid:
    """Points by cells of 0.01° (1.1 km north to south)."""

    CELL = 0.01

    def __init__(self, points: list[dict]):
        self.points = points
        self.cells: dict[tuple[int, int], list[int]] = defaultdict(list)
        for i, p in enumerate(points):
            self.cells[self._key(p)].append(i)

    def _key(self, p: dict) -> tuple[int, int]:
        return math.floor(p["lat"] / self.CELL), math.floor(p["lon"] / self.CELL)

    def within(self, p: dict, limit: float):
        """(distance, index) of every point at most `limit` metres from p."""
        cy, cx = self._key(p)
        dy = math.ceil(limit / 111_000 / self.CELL)
        dx = math.ceil(dy / max(0.2, math.cos(math.radians(p["lat"]))))
        for y in range(cy - dy, cy + dy + 1):
            for x in range(cx - dx, cx + dx + 1):
                for i in self.cells.get((y, x), ()):
                    d = metres(p, self.points[i])
                    if d <= limit:
                        yield d, i


def match(left: list[dict], right: list[dict], limit: float) -> dict[int, int]:
    """One-to-one pairs (index left -> index right), nearest first."""
    grid = Grid(right)
    pairs = sorted((d, i, j) for i, p in enumerate(left) for d, j in grid.within(p, limit))
    out: dict[int, int] = {}
    used: set[int] = set()
    for _, i, j in pairs:
        if i not in out and j not in used:
            out[i] = j
            used.add(j)
    return out


def one_per_site(rows: list[dict]) -> list[dict]:
    """Drop later rows at the same address or within SAME_SITE_M of a kept one."""
    grid = Grid(rows)
    kept: list[dict] = []
    drop: set[int] = set()
    seen: set[str] = set()
    for i, r in enumerate(rows):
        if i in drop or (r.get("address") and r["address"] in seen):
            continue
        if r.get("address"):
            seen.add(r["address"])
        kept.append(r)
        drop.update(j for _, j in grid.within(r, SAME_SITE_M) if j > i)
    return kept


# ---------------------------------------------------------------- SNAP


def clean_name(name: str) -> str:
    return " ".join(name.upper().replace("\u2019", "'").split())


def us_date(text: str) -> date | None:
    text = text.strip()
    if not text:
        return None
    m, d, y = text.split("/")
    return date(int(y), int(m), int(d))


def snap_row(raw: dict[str, str]) -> dict | None:
    """The fields the comparison needs; None without a usable location."""
    if raw["State"].strip() in TERRITORIES:
        return None
    try:
        lat, lon = float(raw["Latitude"]), float(raw["Longitude"])
    except ValueError:
        return None
    if not (18 < lat < 72 and -180 < lon < -60):
        return None
    number, street = raw["Street Number"].strip(), clean_name(raw["Street Name"])
    zipcode = raw["Zip Code"].strip().zfill(5)
    return {
        "name": clean_name(raw["Store Name"]),
        "lat": lat,
        "lon": lon,
        "state": raw["State"].strip(),
        "address": f"{number} {street} {zipcode}" if number and street else "",
        "start": us_date(raw["Authorization Date"]),
        "end": us_date(raw["End Date"]),
    }


def snap_closed(rows: list[dict], alive: list[dict]) -> list[dict]:
    """Sites whose last record ended and where no store of the chain is known.

    A store often has several records with short gaps, so an end date counts
    only if neither an open record nor another current source (`alive`) has a
    store of the chain at the address or within SAME_SITE_M.
    """
    grid = Grid(alive)
    addresses = {a["address"] for a in alive if a.get("address")}
    ended = sorted(
        (r for r in rows if r["end"]), key=lambda r: (r["end"], r["name"]), reverse=True
    )
    return [
        r
        for r in one_per_site(ended)
        if r["address"] not in addresses and not any(True for _ in grid.within(r, SAME_SITE_M))
    ]


def load_snap(patterns: dict[str, re.Pattern]) -> dict[str, list[dict]]:
    path = CACHE / "snap" / "snap.zip"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(get(SNAP_URL).read())
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != SNAP_SHA256:
        raise RuntimeError(f"SNAP register changed (sha256 {digest}); review before use")
    found: dict[str, list[dict]] = {c: [] for c in patterns}
    with zipfile.ZipFile(path) as z:
        text = io.TextIOWrapper(
            z.open(z.namelist()[0]), encoding="utf-8-sig", errors="replace", newline=""
        )
        for raw in csv.DictReader(text):
            name = clean_name(raw["Store Name"])
            chain = next((c for c, p in patterns.items() if p.search(name)), None)
            if chain is None or NOT_A_STORE.search(name):
                continue
            row = snap_row(raw)
            if row:
                found[chain].append(row)
    return found


# ---------------------------------------------------------------- All The Places


def get(url: str, byte_range: str | None = None):
    headers = {"User-Agent": USER_AGENT}
    if byte_range:
        headers["Range"] = byte_range
    for attempt in range(6):
        res = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60)
        # The server sometimes ignores the range and offers all 3 GB.
        if not byte_range or res.status == 206:
            return res
        res.close()
        time.sleep(1 + attempt)
    raise RuntimeError(f"no byte ranges from {url}")


class RemoteFile(io.RawIOBase):
    """Just enough of a file for zipfile to read single members remotely."""

    def __init__(self, url: str):
        self.url, self.pos = url, 0
        self.size = int(get(url, "bytes=0-0").headers["Content-Range"].split("/")[1])

    def seekable(self) -> bool:
        return True

    def readable(self) -> bool:
        return True

    def tell(self) -> int:
        return self.pos

    def seek(self, offset: int, whence: int = 0) -> int:
        self.pos = {0: 0, 1: self.pos, 2: self.size}[whence] + offset
        return self.pos

    def readinto(self, buffer) -> int:
        if self.pos >= self.size:
            return 0
        end = min(self.pos + len(buffer), self.size) - 1
        data = get(self.url, f"bytes={self.pos}-{end}").read()
        buffer[: len(data)] = data
        self.pos += len(data)
        return len(data)


def fetch_atp(wanted: dict[str, set[str]]) -> None:
    """Cache the GeoJSON of every wanted spider, one archive at a time."""
    for run, spiders in sorted(wanted.items()):
        missing = [s for s in sorted(spiders) if not atp_path(run, s).exists()]
        if not missing:
            continue
        print(f"All The Places {run}: {', '.join(missing)}", flush=True)
        with zipfile.ZipFile(io.BufferedReader(RemoteFile(ATP_URL.format(run=run)), 1 << 19)) as z:
            members = {n.rsplit("/", 1)[-1]: n for n in z.namelist()}
            for s in missing:
                path = atp_path(run, s)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(z.read(members[f"{s}.geojson"]))


def atp_path(run: str, spider: str) -> Path:
    return CACHE / "atp" / run / f"{spider}.geojson"


def atp_runs(chain: dict[str, str]) -> list[tuple[str, str]]:
    """(run, spider) of a chain; `spider@run` overrides the chain's run."""
    out = []
    for item in filter(None, chain["atp_spiders"].split("|")):
        spider, _, run = item.partition("@")
        out.append((run or chain["atp_run"], spider))
    return out


def not_open(p: dict) -> bool:
    """Closed for good, or without a single opening hour (closed, not open yet)."""
    return bool(
        p.get("end_date")
        or p.get("opening_hours") == "Mo-Su closed"
        or "CLOSED" in (p.get("name") or "")
    )


def atp_rows(features: list[dict], ticker: str, wikidata: str) -> tuple[list[dict], int]:
    """Open US stores of the wanted brands, and how many have no location."""
    brands = None if wikidata == "*" else set(wikidata.split("|"))
    rows, unlocated = [], 0
    for f in features:
        p = f["properties"]
        if p.get("addr:country", "US") != "US" or p.get("addr:state") in TERRITORIES:
            continue
        if brands is not None and p.get("brand:wikidata") not in brands:
            continue
        # Departments of a store: pharmacy, clinic, fuel station.
        if "shop" not in p and ticker not in DRUG_CHAINS:
            continue
        # A counter in another firm's store: CVS inside Target and Schnucks.
        if p.get("located_in") or not_open(p):
            continue
        geometry = f.get("geometry")
        if not geometry or geometry["type"] != "Point":
            unlocated += 1
            continue
        lon, lat = geometry["coordinates"][:2]
        if not (18 < lat < 72 and -180 < lon < -60):
            continue
        rows.append(
            {
                "name": p.get("name") or p.get("brand") or "",
                "lat": lat,
                "lon": lon,
                "state": p.get("addr:state", ""),
                "ref": str(p.get("ref", "")),
                "spider": p.get("@spider", ""),
                "banner": p.get("brand", ""),
                "kind": f'shop={p["shop"]}' if "shop" in p else f'amenity={p.get("amenity", "")}',
                "postcode": (p.get("addr:postcode") or "")[:5],
            }
        )
    return rows, unlocated


# ---------------------------------------------------------------- comparison


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n", extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


COUNT_FIELDS = [
    "ticker", "chain", "osm", "snap_open", "snap_in_osm", "snap_in_osm_250m",
    "snap_in_osm_1000m", "atp", "atp_unlocated", "atp_in_osm", "atp_in_osm_250m",
    "atp_in_osm_1000m", "missing_in_both", "osm_unconfirmed",
    "snap_closed_since_2017", "osm_at_closed",
]


def compare(chain: dict, osm: list[dict], snap: list[dict] | None,
            atp: list[dict] | None, unlocated: int) -> tuple[dict, dict[str, list[dict]]]:
    """Counts of one chain, and its stores that need a look."""
    count: dict = {"ticker": chain["ticker"], "chain": chain["chain"], "osm": len(osm)}
    lists: dict[str, list[dict]] = {"missing": [], "unconfirmed": [], "closed": []}
    confirmed: set[int] = set()
    missing: dict[str, list[dict]] = {}
    current: list[dict] = []
    sources = {"snap": snap and one_per_site([r for r in snap if not r["end"]]), "atp": atp}
    for key, rows in sources.items():
        if not rows:
            continue
        count["snap_open" if key == "snap" else "atp"] = len(rows)
        pairs = match(rows, osm, MATCH_M)
        count[f"{key}_in_osm"] = len(pairs)
        for limit in SENSITIVITY_M:
            count[f"{key}_in_osm_{limit:.0f}m"] = len(match(rows, osm, limit))
        confirmed.update(pairs.values())
        missing[key] = [r for i, r in enumerate(rows) if i not in pairs]
        current += rows
    if atp is not None:
        count["atp_unlocated"] = unlocated
    if missing:
        both = match(missing.get("snap", []), missing.get("atp", []), MATCH_M)
        if len(missing) == 2:
            count["missing_in_both"] = len(both)
        seen_twice = set(both.values())
        for i, r in enumerate(missing.get("snap", [])):
            lists["missing"].append({**r, "sources": "snap+atp" if i in both else "snap"})
        for i, r in enumerate(missing.get("atp", [])):
            if i not in seen_twice:
                lists["missing"].append({**r, "sources": "atp"})
        # A chain whose reference has no locations cannot confirm anything.
        lists["unconfirmed"] = [r for j, r in enumerate(osm) if j not in confirmed]
        count["osm_unconfirmed"] = len(lists["unconfirmed"])
    if snap:
        closed = [r for r in snap_closed(snap, current) if r["end"] >= WINDOW_START]
        at_osm = match(closed, lists["unconfirmed"], SAME_SITE_M)
        lists["closed"] = [{**r, "in_osm": "yes" if i in at_osm else "no"}
                           for i, r in enumerate(closed)]
        count["snap_closed_since_2017"] = len(closed)
        count["osm_at_closed"] = len(at_osm)
    return count, lists


def load_osm() -> list[dict]:
    rows = read_csv(DATA / "retail_stores_us_all.csv")
    return [{**r, "lat": float(r["lat"]), "lon": float(r["lon"])} for r in rows]


def of_chain(chain: dict[str, str], osm: list[dict]) -> list[dict]:
    banners = chain["osm_banners"].split("|")
    return [
        r
        for r in osm
        if r["ticker"] == chain["ticker"] and (banners == ["*"] or r["banner"] in banners)
    ]


def fetch_chains(chains: list[dict[str, str]]) -> None:
    wanted: dict[str, set[str]] = defaultdict(set)
    for c in chains:
        for run, spider in atp_runs(c):
            wanted[run].add(spider)
    fetch_atp(wanted)


def load_atp(chain: dict[str, str]) -> tuple[list[dict] | None, int]:
    """The chain's stores in All The Places; None if it has no spider."""
    rows: list[dict] | None = None
    unlocated = 0
    for run, spider in atp_runs(chain):
        features = json.loads(atp_path(run, spider).read_text(encoding="utf-8"))["features"]
        part, lost = atp_rows(features, chain["ticker"], chain["atp_wikidata"])
        rows = (rows or []) + [{**r, "retrieved_on": run[:10]} for r in part]
        unlocated += lost
    return None if rows is None else one_per_site(rows), unlocated


def main() -> int:
    chains = read_csv(DATA / "source_chains.csv")
    osm = load_osm()
    fetch_chains(chains)
    snap = load_snap({c["chain"]: re.compile(c["snap_pattern"]) for c in chains if c["snap_pattern"]})

    counts, lists = [], defaultdict(list)
    for c in chains:
        rows, unlocated = load_atp(c)
        count, found = compare(c, of_chain(c, osm), snap.get(c["chain"]), rows, unlocated)
        counts.append(count)
        for key, items in found.items():
            lists[key] += [{**i, "ticker": c["ticker"], "chain": c["chain"]} for i in items]

    write_csv(DATA / "store_source_comparison.csv", COUNT_FIELDS, counts)
    head = ["ticker", "chain", "name", "state", "lat", "lon"]
    write_csv(OUT / "missing_in_osm.csv", [*head, "sources", "address", "start"], lists["missing"])
    write_csv(OUT / "osm_unconfirmed.csv", [*head, "osm_type", "osm_id"], lists["unconfirmed"])
    write_csv(OUT / "snap_closed.csv", [*head, "address", "start", "end", "in_osm"], lists["closed"])
    both = sum(c.get("missing_in_both", 0) for c in counts)
    print(f"{len(counts)} chains, {both} stores in both sources but not in OSM, "
          f"{len(lists['missing'])} in at least one, "
          f"{len(lists['unconfirmed'])} OSM stores unconfirmed, "
          f"{len(lists['closed'])} closed since {WINDOW_START.year}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
