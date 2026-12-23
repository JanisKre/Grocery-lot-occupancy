# Known shocks: does the instrument react?

Days on which a parking lot must look different, and a function that
measures by how much it does. This calibrates the measurement
(`../SPECIFICATION.md`, section 7, V2 and V4). It uses no sales figure and no
price and says nothing about the hypothesis. No store-image has been put
through it yet.

```bash
python3 build_events.py                    # data/events.csv; one download of 0.9 MB, cached
python3 effect.py --images images.csv      # effect per event with a verified date
python3 -m unittest discover -s tests
```

| Kind | Rows | Dates |
| --- | --- | --- |
| Closing days of Costco, Walmart and Kroger, 2016 to September 2026 | 90 | 9 verified (Costco 2026; Walmart's Thanksgiving 2020 to 2024) |
| King Soopers strikes, January 2022 and February 2025 | 2 | both verified |
| Hurricanes of category 3 or more at a landfall on the US mainland | 10 | all verified, NHC best track |

`verified = no` rests on general knowledge. These rows are not reported unless
asked for, but they still disqualify an image as a year-earlier reference.

## How the effect is formed

Affected stores against themselves a year earlier (364 days, ± 45 days, same
outline and source class), less the same change of control stores in the same
days: other firms within 15 km for closing days and strikes, the same firm's
stores outside the circle for hurricanes. The standard error takes stores as
independent, which stores under one storm are not: read it as a lower bound.

## Limits

- The dates of closing days and strikes were read on 23 December 2026 in search
  excerpts of the pages named in the table, not in the companies' own
  notices (Walmart 2021 aside). Hurricane dates come from the data file.
- Walmart's Thanksgiving of 2022 follows from a report of 2023 that calls it
  the fourth year in a row.
- **Which stores** struck or closed is not known. A circle stands in for the
  list (60 km around Denver, 100 km around a landfall), so the effect is diluted
  by stores that stayed open. With a `chain` column, a strike counts King
  Soopers only and not the firm's other banners.
- Before a hurricane lots can be fuller than usual; the window of one day
  before to three days after mixes both. Irma's strongest landfall was in the
  Keys, where few stores are.
- At Christmas most chains close, so few control stores remain.
- The archives hold few images on these days (`../validation/README.md`).

Hurricanes: NOAA National Hurricane Center, HURDAT2 (public domain);
retrieval date in `data/retrieved.json`.
