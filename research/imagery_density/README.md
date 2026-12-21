# Imagery density: is the Esri Wayback archive enough?

Measured on 21 December 2026. Question: how many distinct, dated images does
Esri World Imagery Wayback hold at US grocery stores, and is that enough for
a same-store, year-over-year fill-rate signal per chain and quarter?

**Answer: no, not for a quarterly test.** The archive holds about one usable
image per store every three years. Scaled to every store of a chain, only
Walmart reaches a few hundred images per quarter, and same-store pairs a
year apart stay in the tens. Wayback supports a pilot on annual data
(Walmart first), not the confirmatory study.

## Method

- **Stores**: every OSM object tagged `brand=Walmart` (4,399), `Kroger`
  (1,211) and `Costco` (646) in the US (`fetch_stores.py`, Overpass, 21
  December 2026); a random sample of 100 per chain, seed 20261221
  (`data/stores_sample.csv`). The point is the store building, not the lot.
- **Images** (`measure_density.py`): the app's full Wayback site history
  (`waybackSiteHistory(…, full = true)` in
  `desktop-app/src/main/services/imagery/wayback.service.ts`), ported to
  Python: tilemap walk at z20 and z19 over all 200 releases (2014-02-20 to
  2026-12-17), each holder's metadata at the store point, scenes reduced to
  capture date plus vendor family, sharpest copy kept. Metadata only: no
  tile downloaded, nothing counted. 300 of 300 stores answered; 2,606 scenes
  (`data/scenes.csv`).
- **Figures** (`analyze_density.py`): window 2017-01-01 to 2026-09-30
  (39 calendar quarters). "Usable" means 0.35 m or finer: the detector is
  trained on 0.10–0.20 m, and the app's degradation benchmark gives −3 % at
  0.30 m, −10 % at 0.40 m and −23 % at 0.50 m
  (`docs/imagery-sources.md`). Per-quarter figures are the sample's counts
  scaled to the chain's store count in OSM.

## Results

### Per store, 2017-01 to 2026-09

| Chain | Images (median) | ≤ 0.35 m (median) | ≤ 0.25 m (median) | ≤ 0.35 m per store and year | Stores without any ≤ 0.35 m image |
| --- | --- | --- | --- | --- | --- |
| Costco | 7 | 4 | 1 | 0.37 | 5 % |
| Kroger | 6 | 3 | 1 | 0.30 | 8 % |
| Walmart | 6 | 3 | 0 | 0.31 | 7 % |

27 % of store-years (2017–2025) have at least one usable image.

### What the images are

- Resolution: 13 % aerial (≤ 0.15 m), 2 % 0.15–0.25 m, 33 % 0.25–0.35 m,
  52 % 0.35–0.50 m.
- Vendor: 84 % Maxar/Vantor satellite (WorldView-2/3, GeoEye-1, Legion);
  the rest county and state orthophotos and aerial vendors (Nearmap,
  Sanborn).
- Stated positional accuracy: median 5 m (satellite 4–8.5 m).
- Esri publishes an image a median 374 days after it was taken: the archive
  is a historical source, never a current one.

### Per chain and quarter, scaled to every store (≤ 0.35 m)

| Chain | Stores | Images per quarter, median (min–max) | Quarters under 50 images | Same-store pairs a year apart, median | Quarters with ≥ 30 pairs |
| --- | --- | --- | --- | --- | --- |
| Costco | 646 | 45 (0–181) | 21 of 39 | 6 | 1 of 35 |
| Kroger | 1,211 | 61 (0–460) | 16 of 39 | 0 | 2 of 35 |
| Walmart | 4,399 | 264 (0–1,320) | 1 of 39 | 44 | 22 of 35 |

With 0.50 m scenes admitted (which needs a detector retrained on
satellite imagery), Walmart reaches a median of 660 images and 88 pairs per
quarter, Kroger 170 and 12, Costco 116 and 13.

The pair figures are coarse: one pair in the sample of 100 stands for 44
Walmart, 12 Kroger or 6 Costco pairs.

### When the images were taken

- Months: February–April and October dominate (152 images in March, 34 in
  July): Esri and Maxar prefer leaf-off and cloud-free scenes. Season and
  imagery quality are therefore confounded.
- Weekdays: roughly even (119–164 per day). Satellite passes are in the
  late morning; the hour is not in the metadata.
- Years: uneven (47 images in 2021, 264 in 2025): Esri refreshes its
  mosaic in waves, so a quarter's sample depends on refresh timing, not on
  the stores.
- 6 % are dated on the first of a month and may carry a nominal date.

## What follows

1. **No quarterly study on Wayback.** Kroger and Costco have almost no
   same-store pairs a year apart; Walmart has some, but they are lumpy and
   rest on Esri's choice of cloud-free days, which is not a random sample
   of shopping days.
2. **Annual pilot on Walmart is feasible**: about 1,200 usable store-images
   per year across all 4,400 stores. It can test the first link (fill rate
   against comparable-store sales growth) at year level and measure the
   detector on US satellite scenes.
3. **The detector must be adapted.** 85 % of usable images are 0.25–0.50 m
   satellite scenes; a US label set on Maxar imagery is needed before any
   count is trusted.
4. **The confirmatory study needs another source**: Sentinel-1 radar (free,
   every 6–12 days since 2014, occupancy without single vehicles) or
   purchased archive imagery for a fixed panel of stores and dates.

## Limits

- One point per store (the building); the lot can lie in another mosaic
  tile. The tile at the point stands for the lot.
- OSM misses part of each chain (Walmart lists about 4,600 US stores).
- Wayback holds only what Esri published; scenes Maxar has in its own
  archive are not visible here.
- The licence question for automated counting on World Imagery is open
  (`docs/stock-over-time-papers/research.md`). This measurement reads
  metadata only.

## Reproduce

```bash
python3 fetch_stores.py            # OSM store list and sample (cached in cache/overpass)
python3 measure_density.py         # about 20 minutes, cached in cache/http
python3 analyze_density.py
```
