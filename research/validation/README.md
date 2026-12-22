# Validation windows: do images exist for the checks V2 and V4?

Measured on 22 December 2026. The specification (`../SPECIFICATION.md`,
section 7) validates the measurement before any outcome is loaded: on days
a chain is closed the lot must be near-empty (V2), and during a strike it
must be emptier than a year before (V4). This folder counts the images
that fall into those windows. Nothing is counted on a lot.

**Answer.** On the Wayback archive V2 is feasible for Costco only and V4
is not feasible. On Sentinel-1 both have ample dates, except for the
strike of January 2022.

## Closing days (V2)

Days on which every store of a chain is closed: Christmas Day for all
three chains; for Costco also Easter, Memorial Day, Independence Day,
Labor Day and Thanksgiving; for Walmart Thanksgiving from 2020. These are
taken from general knowledge and must be confirmed against the companies'
holiday hours before the check is run. New Year's Day is left out: sources
put images of unknown day on 1 January (`../imagery_density/README.md`).

| Chain | Wayback: usable images on closing days (100 stores) | Scaled to every store | Sentinel-1: evening passes on closing days (100 stores) | Stores with at least one |
| --- | --- | --- | --- | --- |
| Costco | 9 of 505 (Easter 3, Thanksgiving 3, Independence Day 2, Labor Day 1) | about 58 | 658 | 100 |
| Kroger | 0 of 423 | 0 | 137 (Christmas) | 83 |
| Walmart | 0 of 445 | 0 | 183 (Christmas 101, Thanksgiving 82) | 92 |

Wayback images are 0.35 m or finer, every capture date in the archive;
Sentinel-1 passes are ascending (about 18:00 local solar time), 2016-01 to
2026-09.

No usable Wayback image of the 300 stores was taken on a Christmas Day.
Imagery vendors do not avoid holidays (Costco has 9), but one closing day
a year is too few at 0.3 images per store and year.

## King Soopers strikes (V4)

117 King Soopers stores are mapped in OpenStreetMap
(`data/king_soopers_stores.csv`; 93 tagged Colorado, 1 Wyoming, 23 without
a state). The strikes began on 12 January 2022 and on 6 February 2025
(`../SPECIFICATION.md`, source 5). The windows used here end on
21 January 2022 and 17 February 2025; the end dates are not verified, and
not every one of the 117 stores was on strike. Both must be settled from
the union's and the company's statements before the check is run.

| Window | Wayback, 0.35 m or finer | Wayback, up to 0.50 m | Sentinel-1 evening passes |
| --- | --- | --- | --- |
| 12–21 January 2022 | none | 16 stores, one WorldView-2 pass of 20 January 2022 at 0.5 m; none with an image of the same store about a year apart | none: the last evening pass is on 14 or 19 December 2021, the next on 24 July 2022 (`../sentinel1_density/README.md`, "The gap after Sentinel-1B") |
| 6–17 February 2025 | none | none | 212 passes at all 117 stores; at each store one has a pass in the same orbit a year earlier |

At these stores Wayback holds 0.44 usable images per store and year
(503 images, 2017-01 to 2026-09), slightly more than the 300-store sample.

## What follows

1. **V2 on Wayback: Costco only**, about 58 images across all stores. That
   is enough to see whether the detector reports a near-empty lot, not
   enough for an estimate per source class.
2. **V4 on Wayback: no.** The one pass during the 2022 strike is coarser
   than the detector's range and has no year-apart partner in the archive.
   It shows that the vendor's own archive holds the scene: one purchased
   pass of Denver on 20 January 2022 and one of a January a year apart
   would give V4 for 16 stores.
3. **Sentinel-1 has the dates for V2 at every chain and for V4 in 2025.**
   Whether its backscatter falls on those days is the first test of that
   measurement, and it needs no outcome data.

## Reproduce

```bash
python3 ../imagery_density/measure_density.py \
    --stores data/king_soopers_stores.csv \
    --out data/king_soopers_scenes.csv --status data/king_soopers_status.csv
python3 windows.py        # Wayback: data/windows.json
python3 s1_windows.py     # Sentinel-1 catalogue: data/s1_windows.json
```

`data/king_soopers_stores.csv` is the King Soopers part of
`datasets/data/retail_stores_us_all.csv` before de-duplication, in the
column layout the Wayback script reads.
