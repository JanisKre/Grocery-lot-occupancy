"""Firm records and earnings-announcement times from SEC EDGAR.

For every candidate firm in datasets/data/firms.csv:

1. the firm's EDGAR record: name, SIC code, fiscal year end. The SIC code
   decides whether the firm is a retailer in the sense of the study and
   which segment it belongs to (research/SPECIFICATION.md, section 3);
2. every 8-K with item 2.02 (results of operations) filed from 2016 on,
   with its acceptance time. The acceptance time fixes day 0 of the
   announcement return (section 5);
3. the end date of every fiscal quarter, from the report dates of the
   10-Q and 10-K filings. Images are assigned to a firm's fiscal quarters
   with these dates (section 4, "Aggregation").

No sales figure, no estimate and no price is read: only the filing index.
Every answer is cached on disk. data.sec.gov answers a client without a
contact address; the filings themselves (www.sec.gov/Archives) do not, so
nothing is fetched from there.

Usage:  python3 fetch_edgar.py
Output: data/firms_edgar.csv, data/announcements.csv, data/fiscal_periods.csv
"""

from __future__ import annotations

import csv
import json
import time
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
CACHE = HERE / "cache" / "http"
FIRMS = HERE.parent.parent / "datasets" / "data" / "firms.csv"
USER_AGENT = "grocery-lot-occupancy-research/0.1 (EDGAR filing index)"
BASE = "https://data.sec.gov/submissions/"
FIRST_FILING = "2016-01-01"
FIRST_PERIOD = "2014-06-30"  # quarter ends from here on: the year-earlier legs
EASTERN = ZoneInfo("America/New_York")


def get_json(name: str) -> dict:
    path = CACHE / name
    if path.exists():
        return json.loads(path.read_text())
    req = urllib.request.Request(BASE + name, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as res:
        payload = json.load(res)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload))
    time.sleep(0.3)  # SEC fair access: at most 10 requests a second
    return payload


def segment_of(sic: int) -> str:
    """Segment and exclusions of section 3; '' if the code is no retailer."""
    if not 5200 <= sic <= 5999:
        return ""
    if 5500 <= sic <= 5599 or 5800 <= sic <= 5899 or 5960 <= sic <= 5969:
        return ""
    if sic in (5331, 5399, 5912) or 5400 <= sic <= 5499:
        return "food_consumables"
    if sic == 5311 or 5600 <= sic <= 5699:
        return "apparel_department"
    return "home_hardlines"


def filings(record: dict) -> list[dict]:
    """All filings of a firm as rows: the recent block plus the older files."""
    blocks = [record["filings"]["recent"]]
    for extra in record["filings"].get("files", []):
        blocks.append(get_json(extra["name"]))
    rows = []
    for b in blocks:
        for i in range(len(b["accessionNumber"])):
            rows.append({k: b[k][i] for k in b})
    return rows


def main() -> None:
    with FIRMS.open(encoding="utf-8", newline="") as f:
        firms = list(csv.DictReader(f))
    today = date.today().isoformat()
    firm_rows: list[dict] = []
    ann_rows: list[dict] = []
    period_rows: list[dict] = []
    for firm in firms:
        cik = int(firm["cik"])
        record = get_json(f"CIK{cik:010d}.json")
        sic = int(record.get("sic") or 0)
        firm_rows.append(
            {
                "ticker": firm["ticker"],
                "cik": cik,
                "edgar_name": " ".join(record.get("name", "").split()),
                "edgar_tickers": "|".join(record.get("tickers") or []),
                "sic": sic or "",
                "sic_description": record.get("sicDescription", ""),
                "fiscal_year_end": record.get("fiscalYearEnd", ""),
                "segment_by_sic": segment_of(sic),
                "segment_in_firms_csv": firm["segment"],
                "retrieved_on": today,
            }
        )
        n = 0
        all_filings = filings(record)
        ends: dict[str, str] = {}
        for row in all_filings:
            if row.get("form") in ("10-Q", "10-K", "10-KT") and row.get("reportDate"):
                if row["reportDate"] >= FIRST_PERIOD:
                    ends.setdefault(row["reportDate"], row["form"])
        for end in sorted(ends):
            period_rows.append({"ticker": firm["ticker"], "period_end": end, "form": ends[end]})
        for row in all_filings:
            items = str(row.get("items", "")).split(",")
            if row.get("form") != "8-K" or "2.02" not in items:
                continue
            if row["filingDate"] < FIRST_FILING:
                continue
            accepted = datetime.fromisoformat(
                row["acceptanceDateTime"].replace("Z", "+00:00")
            ).astimezone(timezone.utc)
            local = accepted.astimezone(EASTERN)
            ann_rows.append(
                {
                    "ticker": firm["ticker"],
                    "accession": row["accessionNumber"],
                    "items": row["items"],
                    "filing_date": row["filingDate"],
                    "report_date": row.get("reportDate", ""),
                    "accepted_utc": accepted.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "accepted_eastern": local.strftime("%Y-%m-%d %H:%M:%S"),
                    # Accepted at or after 16:00 Eastern: the market reacts on
                    # the next trading day. Before 09:30 or during trading:
                    # the same day.
                    "after_close": int(local.hour >= 16),
                }
            )
            n += 1
        print(f'{firm["ticker"]}: SIC {sic} {record.get("sicDescription", "")!r}, '
              f"{n} earnings 8-Ks", flush=True)

    DATA.mkdir(exist_ok=True)
    with (DATA / "firms_edgar.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(firm_rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(firm_rows)
    ann_rows.sort(key=lambda r: (r["ticker"], r["accepted_utc"]))
    with (DATA / "announcements.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(ann_rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(ann_rows)
    with (DATA / "fiscal_periods.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(period_rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(period_rows)
    print(f"{len(firm_rows)} firms, {len(ann_rows)} announcements, "
          f"{len(period_rows)} fiscal quarter ends")


if __name__ == "__main__":
    main()
