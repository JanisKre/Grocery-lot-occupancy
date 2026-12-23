"""Quarterly revenue from the XBRL company facts of SEC EDGAR.

Loads sales figures, so it REFUSES TO RUN while ../SPECIFICATION.md is not
frozen (freeze.py). It has not been run yet.

For every firm in datasets/data/firms.csv it reads the company-facts record
(data.sec.gov, answers without a contact address) and writes the revenue of
each fiscal quarter per concept (surprise.CONCEPTS) as first filed:

- a fact that spans one quarter is taken as it is;
- a fourth quarter without one is the fiscal year less its first three
  quarters (the year-to-date figure with the same first day), marked
  `derived`, with the accession number of the annual report;
- later restatements are ignored: the market knew the first figure.

Held-out quarters (ending from 1 January 2025) are left out unless
--held-out is given, which belongs to the one opening of that period.

Usage:  python3 fetch_revenue.py [--held-out]
Output: data/revenue.csv
Standard library only.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
import urllib.request
from datetime import date, timedelta
from pathlib import Path

from freeze import NotFrozen, require_frozen
from surprise import CONCEPTS, HELD_OUT_FROM, HERE
from validate import read_periods

CACHE = HERE / "cache" / "companyfacts"
FIRMS = HERE.parent.parent / "datasets" / "data" / "firms.csv"
USER_AGENT = "grocery-lot-occupancy-research/0.1 (EDGAR company facts)"
BASE = "https://data.sec.gov/api/xbrl/companyfacts/"
QUARTER = (75, 125)
THREE_QUARTERS = (245, 295)
YEAR = (350, 380)
# A fact's last day and the report date of the filing may differ slightly.
SNAP_DAYS = 7
FIELDS = ["ticker", "period_start", "period_end", "concept", "revenue_usd",
          "accession", "filed_on", "derived", "downloaded_on"]


def quarterly(facts: dict, concept: str) -> list[dict]:
    """Revenue per quarter of one concept, as first filed."""
    units = facts.get("facts", {}).get("us-gaap", {}).get(concept, {}).get("units", {})
    first: dict[tuple[date, date], dict] = {}
    for fact in units.get("USD", []):
        if "start" not in fact or not str(fact.get("form", "")).startswith("10-"):
            continue
        span = (date.fromisoformat(fact["start"]), date.fromisoformat(fact["end"]))
        if span not in first or fact["filed"] < first[span]["filed"]:
            first[span] = fact

    def spans(limits: tuple[int, int]) -> list[tuple[date, date]]:
        return [s for s in first if limits[0] <= (s[1] - s[0]).days + 1 <= limits[1]]

    def row(start: date, end: date, usd: float, fact: dict, derived: bool) -> dict:
        return {"start": start, "end": end, "usd": usd, "accession": fact["accn"],
                "filed": fact["filed"], "derived": derived}

    out = {s[1]: row(*s, first[s]["val"], first[s], False) for s in sorted(spans(QUARTER))}
    for start, end in spans(YEAR):
        if end in out:
            continue
        for part in spans(THREE_QUARTERS):
            if part[0] != start:
                continue
            begin = part[1] + timedelta(days=1)
            if QUARTER[0] <= (end - part[1]).days <= QUARTER[1]:
                usd = first[(start, end)]["val"] - first[part]["val"]
                out[end] = row(begin, end, usd, first[(start, end)], True)
    return [out[end] for end in sorted(out)]


def snap(end: date, known: set[date]) -> date | None:
    """The firm's fiscal quarter end nearest to a fact's last day."""
    near = min(known, key=lambda d: abs((d - end).days), default=None)
    return near if near and abs((near - end).days) <= SNAP_DAYS else None


def rows_of(ticker: str, facts: dict, known: set[date], held_out: bool, read_on: str) -> list[dict]:
    out = []
    for concept in CONCEPTS:
        for q in quarterly(facts, concept):
            end = snap(q["end"], known)
            if end is None or (end >= HELD_OUT_FROM and not held_out):
                continue
            out.append(dict(zip(FIELDS, [
                ticker, (q["start"] + (end - q["end"])).isoformat(), end.isoformat(),
                concept, q["usd"], q["accession"], q["filed"], int(q["derived"]), read_on,
            ])))
    return out


def get_facts(cik: int) -> tuple[dict, str]:
    """The record and the day it was downloaded; cached on disk."""
    path = CACHE / f"CIK{cik:010d}.json"
    if not path.exists():
        req = urllib.request.Request(BASE + path.name, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=60) as res:
            payload = json.load(res)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"downloaded_on": date.today().isoformat(), "facts": payload}))
        time.sleep(0.3)  # SEC fair access: at most 10 requests a second
    held = json.loads(path.read_text())
    return held["facts"], held["downloaded_on"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--held-out", action="store_true", help="also write the held-out quarters")
    args = ap.parse_args()
    try:
        commit = require_frozen()
    except NotFrozen as error:
        print(error)
        return 1
    print(f"Specification frozen at {commit}")
    periods = read_periods()
    rows: list[dict] = []
    with FIRMS.open(encoding="utf-8", newline="") as f:
        for firm in csv.DictReader(f):
            facts, read_on = get_facts(int(firm["cik"]))
            found = rows_of(firm["ticker"], facts, periods.get(firm["ticker"], set()),
                            args.held_out, read_on)
            print(f'{firm["ticker"]}: {len(found)} values')
            rows += found
    with (HERE / "data" / "revenue.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    return 0


if __name__ == "__main__":
    sys.exit(main())
