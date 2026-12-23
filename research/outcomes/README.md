# Outcomes

What the fill rate is tested against (`../SPECIFICATION.md`, section 5).
On 23 December 2026 this folder holds the frame of the outcome data and the
tools to collect them, not the outcomes: no sales figure, no estimate and no
share price.

## Firm records and announcement times

```bash
python3 fetch_edgar.py     # about one minute, cached in cache/http
```

Reads `datasets/data/firms.csv` and asks SEC EDGAR (`data.sec.gov`, filing
index only) for each of the 38 candidate firms. Retrieved on 22 December
2026.

| File | Rows | Content |
| --- | --- | --- |
| `data/firms_edgar.csv` | 38 | EDGAR name, SIC code, fiscal year end, the segment the SIC code gives |
| `data/announcements.csv` | 1,504 | Every 8-K with item 2.02 filed from 2016 on: accession number, acceptance time (UTC and Eastern), whether it was accepted at or after 16:00 Eastern |
| `data/fiscal_periods.csv` | 1,628 | End date of every fiscal quarter from mid-2014, from the report dates of the 10-Q and 10-K filings |

Findings:

- All 38 candidates carry a retail SIC code that the rule of section 3
  admits, and the segment by SIC code equals the draft assignment for every
  firm. Eight records carry no ticker any more (Smart & Final, Big Lots,
  Walgreens, Rite Aid, J. C. Penney, Bed Bath & Beyond, At Home, Michaels);
  J. C. Penney and Bed Bath & Beyond are filed under the names of their
  successor shells.
- 494 of 1,504 announcements (33 %) were accepted at or after 16:00
  Eastern; for these day 0 is the next trading day.
- Fiscal quarters last 84 to 119 days (12, 13, 14, 16 or 17 weeks, or a
  calendar quarter). One report date is wrong at the
  source (Tractor Supply, 10-K for 2014, dated 2015-02-18); it lies before
  the window, and `../measurement/fill.py` rejects a quarter of implausible
  length.
- The acceptance time in the EDGAR JSON is UTC: Walmart's releases are
  accepted at 10:59 or 11:59 UTC, that is 06:59 Eastern in summer and
  winter.
- An 8-K with item 2.02 is not always a quarterly report (sales updates,
  pre-announcements). The quarterly reports are matched to fiscal quarters
  when the outcome data are collected.

The filings themselves (`www.sec.gov/Archives`) answer only clients that
state a contact address. Reading the releases is therefore left to the
owner's own client and is not part of this script.

## Collecting the outcomes

| Script | What it does |
| --- | --- |
| `validate.py` | Checks a file of reported figures: one row per value with accession number and download date. The app imports the same format (`docs/outcomes.md`) |
| `fetch_revenue.py` | Revenue per fiscal quarter as first filed, from EDGAR's XBRL company facts. **Refuses to run while the specification is not frozen**, and has not been run |
| `surprise.py` | Y3 from that revenue: change of revenue per week on a year earlier, less its mean over the 8 quarters before, divided by their standard deviation (n − 1) |
| `freeze.py` | Reads from `../SPECIFICATION.md` whether it is frozen: its table must name a date and a commit |

```bash
python3 validate.py outcomes.csv
python3 fetch_revenue.py          # only after the freeze
python3 surprise.py               # writes rows in the format of validate.py
python3 -m unittest discover -s tests
```

Held-out quarters are left out by `fetch_revenue.py` and `surprise.py` unless
`--held-out` is given. The XBRL concepts and their order (`surprise.CONCEPTS`)
are general knowledge; compare them with the filings before the first run.
Y1 and Y2 are not in XBRL and are read by hand. The tests use invented
figures.

## Who reports transactions

`disclosure.csv` lists, per firm, whether its quarterly release states the
growth of comparable transactions (outcome Y1). Only Walmart is verified;
six firms are marked `likely` from general knowledge and the rest
`unknown`. The list is completed from the releases and fixed at freeze. It
decides how many firms the first test (P1) has; P1 needs 8.
