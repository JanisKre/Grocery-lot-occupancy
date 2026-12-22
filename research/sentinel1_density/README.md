# Sentinel-1: how often, and at what time of day?

Measured on 22 December 2026. Question: the Wayback archive holds about one
usable image per store every three years (`../imagery_density/README.md`).
Does the free Sentinel-1 radar archive hold enough dated passes per store
for a same-store, year-over-year signal per quarter?

**Answer: the dates are there, the time of day is the limit.** A store has
a median of 7 passes per quarter in one viewing geometry, and 36 to 37 of
39 quarters pair with the same quarter a year earlier. But every pass is
at about 06:00 or 18:00 local solar time, and about one store in ten has
no evening pass for months or years after Sentinel-1B failed in December
2021. Whether radar backscatter measures the fill of these lots is not
tested here.

## Method

- **Stores**: the 300 stores of the Wayback measurement (100 each of
  Walmart, Kroger and Costco, `../imagery_density/data/stores_sample.csv`).
- **Passes** (`measure_s1.py`): every Sentinel-1 GRD acquisition whose
  footprint covers the store point from 2016-01-01 to 2026-09-30, from the
  STAC catalogue of the Microsoft Planetary Computer (collection
  `sentinel-1-grd`), one query per store and year. Catalogue only:
  acquisition time, satellite, orbit direction, relative orbit. No radar
  image was downloaded. 183,775 acquisitions, 171,630 of them in the
  window 2017-01-01 to 2026-09-30 (39 quarters).
- A pass is compared only with passes of the same relative orbit (the same
  viewing geometry). A store's series is its ascending orbit with the most
  passes. Two products of one pass on one day count once.
- Local solar time is UTC plus longitude ÷ 15.

## Results

### Time of day

| Orbit direction | Acquisitions | Local solar time |
| --- | --- | --- |
| Ascending | 122,307 (71 %) | 18:00 (122,301), 17:00 (6) |
| Descending | 49,323 (29 %) | 06:00 (49,288), 07:00 (35) |

The morning pass sees a lot before opening. Only the evening pass can see
customers, and it sees the early-evening hour only: the measurement cannot
follow the time of day the Wayback satellite scenes show (late morning).
Because the repeat cycle is 6 or 12 days, the weekday changes from pass to
pass.

### Per store, evening orbit, 2017-01 to 2026-09

| Chain | Passes per quarter (median) | Days between passes (median) | Quarters with ≥ 3 passes (median of 39) | Quarters paired a year apart (median) | Paired quarters, 10th percentile | Stores under 30 paired quarters | Stores with a gap over 90 days | Over 365 days |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Costco | 7 | 12 | 38.5 | 36 | 25 | 13 of 100 | 21 | 9 |
| Kroger | 7 | 12 | 39 | 37 | 36 | 2 of 100 | 3 | 1 |
| Walmart | 7 | 12 | 39 | 36 | 33 | 10 of 100 | 23 | 9 |

A paired quarter has at least 3 passes and at least 3 in the same quarter
a year earlier. Over all stores and quarters: 7.2 passes per quarter (28.7
per year) in the store's evening orbit, 96 % of store-quarters with at
least 3, 2.8 % with none. 151 stores lie in two ascending orbits, 15 in
three; all ascending orbits together give 9.8 passes per quarter.

For comparison, Wayback gives 0.30 to 0.37 usable images per store and
year.

### Over time

| Year | Passes per quarter (mean) | Store-quarters with ≥ 3 |
| --- | --- | --- |
| 2017 | 6.5 | 99.6 % |
| 2018 | 6.7 | 95.8 % |
| 2019 | 8.1 | 99.8 % |
| 2020 | 8.3 | 99.8 % |
| 2021 | 8.2 | 99.3 % |
| 2022 | 6.3 | 92.0 % |
| 2023 | 6.4 | 92.9 % |
| 2024 | 5.5 | 88.5 % |
| 2025 | 8.1 | 96.8 % |
| 2026 | 7.8 | 97.2 % |

Satellites in the window: Sentinel-1A 127,890 acquisitions, 1B 28,453, 1C
10,876, 1D 4,411.

### The gap after Sentinel-1B

Sentinel-1B stopped in December 2021. Where it had flown the evening
orbit, evening passes stop:

- At 296 stores with evening passes before and after 23 December 2021,
  the gap across that date is 12 days at the median, but more than 48 days
  at 30 stores, more than 180 days at 19, and up to 1,541 days.
- At all 117 King Soopers stores (Denver area, `../validation/`) the last
  evening pass before the gap is on 14 or 19 December 2021 and the next on
  24 July 2022. In between only morning passes exist.

A panel that needs every quarter loses these stores for 2022; the gap is a
property of the region, so it removes whole metropolitan areas, not a
random tenth of the stores.

## What follows

1. **Sentinel-1 solves the density problem, not the measurement
   problem.** About 90 times more dated observations per store than
   Wayback, on fixed dates that nobody selected for clear weather. Radar
   also sees through cloud, which removes the confounding of season and
   image quality the Wayback sample shows.
2. **It is a different measurement.** Resolution is about 20 m: occupancy
   is read from backscatter over the lot, not from counted vehicles
   (Drouyer and de Franchis 2020, validated on French retail car parks;
   `../SPECIFICATION.md`, source 6). It needs its own protocol and its own
   validation, and it will work on large lots only: a Walmart or Costco
   lot covers a few hundred pixels, a dollar store's lot a handful. Lot
   areas are not measured yet.
3. **Validation data exist** (`../validation/README.md`): 658 evening
   passes on days Costco is closed at the 100 Costco stores alone, and 212
   passes at all 117 King Soopers stores during the strike of February
   2025; at every store one of them has a pass in the same orbit a year
   earlier.
4. **Done since**: the closing-day test at Costco
   (`../sentinel1_pilot/README.md`). The lot is 1.3 dB darker on closing
   days; the test is passed on draft bars.

## Limits

- The catalogue lists acquisitions whose footprint covers the store
  point; a pass at the edge of the swath is listed like any other.
- Counts are days with a pass per relative orbit; the incidence angle
  within an orbit is the same from pass to pass, across orbits it is not.
- Three chains with large lots; the wider sample of the specification is
  not measured.
- Nothing here shows that backscatter tracks fill at US grocery lots;
  the pilot shows closed against open at Costco, not fill.

## Reproduce

```bash
python3 measure_s1.py     # about 6 minutes, 3,300 queries, cached in cache/http
```

Writes `data/s1_store_quarters.csv` (passes per store, quarter and
relative orbit) and `data/summary.json`.
