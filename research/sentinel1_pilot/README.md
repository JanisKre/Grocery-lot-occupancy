# Sentinel-1 pilot: does the radar see a closed store?

Measured on 22 December 2026, by the protocol in
[PROTOCOL.md](./PROTOCOL.md), which was written before the first pixel was
read. This is check V2 of `../SPECIFICATION.md` (section 7) for
Sentinel-1. No sales figure and no share price is involved.

**Answer: yes.** On a weekday on which Costco is closed, the backscatter
of its parking lots at about 18:00 is 1.3 dB lower than on neighbouring
open weekdays (95 % interval 1.0 to 1.6 dB, 314 store-days at 60 stores).
The store roofs do not change, and open weekdays do not differ from their
neighbours. The draft bars of the protocol are passed. The effect of a
whole closed day is only 1.2 times the noise of a single pass, so this
shows that the radar sees parked cars, not that it can measure a change of
a few points of fill.

## What was measured

- **Stores**: of the 100 Costco stores of the fixed sample, 67 have a
  parking outline of at least 1 ha and a roof in OpenStreetMap; 25 have no
  parking polygon at all, 8 a lot below 1 ha. 60 of the 67 have a weekday
  closing day with a pass and at least two references. Lots: 123 to 807
  pixels of 10 m, median 350 (3.5 ha).
- **Radar**: Sentinel-1 RTC (gamma-nought, 10 m, terrain-corrected) from
  the Microsoft Planetary Computer; 3,168 store-passes, 2016 to 2026,
  none failed. In 10 of them less than 90 % of the lot pixels are valid;
  VH is missing or invalid in 83.
- **Signal**: mean backscatter over the lot pixels, in dB; *d* is the
  closing day less the mean of two to four open weekdays in the same orbit
  within 30 days.

## Results

VV, mean of *d* with a standard error clustered by store and by date:

| | *d* (dB) | 95 % interval | Store-days | Stores | Dates |
| --- | --- | --- | --- | --- | --- |
| **Lot, weekday closing days** | **−1.30** | −1.60 to −1.01 | 314 | 60 | 43 |
| Placebo: roof, same passes | +0.02 | −0.06 to +0.11 | 314 | 60 | 43 |
| Placebo: lot, pseudo-events (open weekdays) | −0.08 | −0.24 to +0.09 | 291 | 60 | 64 |
| Placebo: lot, morning passes on closing days | −0.34 | −0.52 to −0.15 | 206 | 38 | 43 |
| Lot minus roof | −1.33 | −1.64 to −1.02 | 314 | 60 | 43 |
| Lot, closing days on a weekend | −1.49 | −1.85 to −1.14 | 108 | 48 | 16 |

VH gives the same picture: lot −1.05 dB (−1.28 to −0.82), roof −0.07,
pseudo-events −0.07, morning −0.34 (−0.46 to −0.23).

By holiday (VV, lot, weekdays): Christmas −1.38, Independence Day −1.25,
Labor Day −1.29, Memorial Day −1.20, Thanksgiving −1.44 dB; every interval
lies below zero. The drop is about the same in summer and in the snow
season.

Draft bars: the event interval lies below zero; the roof and pseudo-event
placebos include zero; the morning placebo does not include zero but is
under half the event estimate. **Passed**, for VV and for VH.

Not in the protocol, for description only: 86 % of the 314 store-days
have a negative *d* (54 % of the pseudo-events); 56 of 60 stores have a
negative mean. The lot is at −5.9 dB on open weekdays and −7.4 dB on
closing days; the roof at −1.1 dB.

## How to read it

1. **The radar sees the cars.** The drop is on the lot and not on the
   roof, on the closing day and not on other days, in the evening more
   than in the morning, and of about the same size for five holidays
   from May to December. Rain, snow or the sensor would not produce that
   pattern.
2. **The morning placebo is not zero.** At about 06:00 the lot is 0.34 dB
   darker on a closing day than on an open weekday. The protocol assumed
   an empty lot at that hour on any day; staff and deliveries before
   opening would explain the difference **[K]**, but that is not checked.
3. **An empty lot is still bright.** Closing the store removes about a
   quarter of the lot's backscatter (1.3 dB). The rest comes from what
   does not move: the building's edge, lamp posts, trees, and the cars
   that stay.
4. **One pass is noisy.** An open weekday differs from its neighbours by
   1.08 dB (standard deviation of *d* over the pseudo-events); the whole
   difference between closed and open is 1.2 times that. Arithmetic, not a
   result: if passes were independent and the response in dB linear, the
   year-over-year change of a quarter of seven passes at one store would
   carry a noise of about 0.6 dB, 44 % of the closed-to-open difference;
   over 600 stores about 2 %. Passes are not independent across stores
   (the date clusters here show it), so the real figure is larger. A
   change of a few percent of customers is therefore at the edge of what a
   chain of several hundred stores could show, before any systematic
   error of the sensor.

## Limits

- **The bars are drafts** set by this protocol, not by the owner
  (`../SPECIFICATION.md`, section 10). The protocol was not committed
  before the run; its priority rests on this statement.
- 60 of 100 stores: the ones whose lot is mapped in OpenStreetMap. Nobody
  checked an outline against an image; a lot within 300 m may be a
  neighbour's.
- Costco only: large lots of 1 to 8 ha. A dollar store's lot is a handful
  of pixels.
- Closing days are taken from general knowledge, not from the company's
  holiday hours. A wrong day would weaken the result, not create it.
- One hour of the day, about 18:00 local solar time.
- Nothing here relates backscatter to the number of cars, or to a
  year-over-year change.

## What follows

The next test is the one the study needs: does the year-over-year change
of a store's backscatter track a known change in visits? That needs its
own protocol, a reference for visits (the King Soopers strike of February
2025 has passes at all 117 stores; a visits panel would be better), and a
decision whether the bars used here stand.

## Reproduce

```bash
python3 lots.py              # outlines from OpenStreetMap, cached
python3 extract.py --plan    # events and passes from the catalogue, no pixel
python3 extract.py           # about 8 minutes; transfers roughly 3 GB, keeps 48 MB in cache/
python3 analyze.py           # tables and data/results.json
python3 -m unittest discover -s tests
```

| File | Content |
| --- | --- |
| `data/lots.json`, `data/lots.csv` | Parking and building outlines per store; pixels; whether the store enters |
| `data/events.csv` | Events, pseudo-events and their references, from the catalogue |
| `data/backscatter.csv` | Mean linear backscatter of lot and roof per store and pass, VV and VH, with the product name |
| `data/results.json` | Every estimate of the tables above |

The reader (`rtc.py`) decodes the cloud-optimised GeoTIFFs with the
standard library and transfers only the tile rows it needs. Its first
decoded pixel was compared with the provider's own point query
(0.2263 in both).

## Sources and licences

- Sentinel-1 RTC, Microsoft Planetary Computer, collection
  `sentinel-1-rtc`, licence CC BY 4.0 (catalogue record read on
  22 December 2026); processed by Catalyst from ESA's GRD products.
  Contains modified Copernicus Sentinel data 2016–2026.
- Outlines © OpenStreetMap contributors, ODbL 1.0, retrieved on
  22 December 2026.
