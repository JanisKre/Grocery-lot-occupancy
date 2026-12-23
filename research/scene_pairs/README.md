# Scene pairs: is another firm's store in the same image?

Measured on 22 December 2026. The scene-adjusted measure
(`../SPECIFICATION.md`, section 4) subtracts from a store's fill the fill
of other firms' stores in the same image within 15 km. The difference is
free of weather, season, hour and image quality. It exists only where such
a store is in the image. Two questions: how often is another firm's store
near, and how often does a nearby store share the image?

**Answer.** Nearly always near, and the nearest store of another firm is
in the same image in 182 of 185 cases. Three of four stores have another
candidate firm's store within 1 km. The measure therefore loses few
images; it does not create any: the archive still holds about 0.3 usable
images per store and year.

## Method

- **Geometry** (`pairs.py geometry`): for each of the 68,932 stores of the
  38 candidate firms (`datasets/data/retail_stores_us_all.csv`), the
  stores of other candidate firms within 1, 5 and 15 km, by great-circle
  distance between the mapped points.
- **Shared images of two firms** (`pairs.py scenes`): a fixed sample of 60
  stores, taken firm by firm in the order of the SHA-256 hash of the OSM
  object, each with its nearest store of another firm. Image metadata of
  both from the Wayback archive with `../imagery_density/measure_density.py`.
  An image of the anchor is shared if the partner has an image of the same
  capture date and vendor family.
- **Shared images by distance** (`pairs.py within FILE`): the same test
  for every pair of stores up to 15 km apart in the two metadata sets that
  already exist, the 300 stores of `../imagery_density/` and the 117 King
  Soopers stores of `../validation/`. These are pairs of the same or
  different firms: whether two points share an image depends on the
  imagery, not on who trades there.
- Usable images only: 0.35 m or finer, captured 2017-01-01 to 2026-09-30.
  Metadata only; no tile was downloaded and nothing was counted.

## Results

### Another firm's store nearby

| Firm | Stores | Within 1 km | Within 5 km | Within 15 km | Other firms within 15 km (median) |
| --- | --- | --- | --- | --- | --- |
| All 38 | 68,932 | 74.6 % | 92.1 % | 97.2 % | 21 |
| Walmart | 5,208 | 78.6 % | 97.6 % | 98.9 % | 19 |
| Kroger | 2,581 | 78.5 % | 99.0 % | 99.8 % | 22 |
| Costco | 642 | 80.2 % | 99.7 % | 100 % | 24 |
| Target | 2,008 | 94.7 % | 100 % | 100 % | 23 |
| Home Depot | 2,019 | 89.7 % | 100 % | 100 % | 22 |
| Tractor Supply | 1,608 | 76.4 % | 97.6 % | 99.4 % | 9 |
| Dollar General | 11,389 | 33.3 % | 61.5 % | 86.3 % | 7 |

Every firm is in `data/pair_geometry.csv`. Dollar General is the only firm
below 70 % within 1 km; 23 of the 38 are above 90 %.

### Shared images by distance

| Distance | 300 stores: pairs | Usable images | Shared | King Soopers: pairs | Usable images | Shared |
| --- | --- | --- | --- | --- | --- | --- |
| up to 1 km | 4 | 23 | 96 % | 4 | 22 | 100 % |
| 1–5 km | 18 | 58 | 79 % | 244 | 1,164 | 79 % |
| 5–15 km | 136 | 484 | 55 % | 1,812 | 8,645 | 49 % |

Pairs are ordered (each store once as anchor). The King Soopers stores lie
in one metropolitan area, which one satellite pass often covers whole; the
300 stores are spread over the country, so few of them are near each
other.

### Shared images of two firms

60 pairs with anchors from all 38 firms; 120 stores, 1,062 dated images,
369 of them usable (0.32 per store and year, as in the 300-store sample).

| Distance to the partner | Pairs | Usable images of the anchor | Partner in the same image | Pairs with at least one shared image |
| --- | --- | --- | --- | --- |
| up to 1 km | 56 | 169 | 168 (99 %) | 52 |
| 1–5 km | 3 | 12 | 12 | 3 |
| 5–15 km | 1 | 4 | 2 | 1 |
| All | 60 | 185 | 182 (98 %) | 56 |

The four pairs without a shared image are the four whose anchor has no
usable image at all. Of the shared images 109 are satellite scenes of one
vendor; the other 73 come from aerial surveys and regional sources.

## What follows

1. **The scene-adjusted measure is feasible wherever images exist.** A
   partner within 1 km is in the same image; within 5 km in four of five.
   The radius of 15 km in the specification is generous: beyond 5 km half
   of the images are not shared, and the capture-date test here cannot see
   whether the partner's lot is cloud-free.
2. **Near is not the same as comparable.** Another firm's store within
   1 km is often on the same retail site, and may share the lot. Stores on
   shared lots are excluded from the primary measure (section 3); whether
   enough pairs of own-lot stores remain is not measured here and needs
   the outlines.
3. **Dollar General** has a partner within 1 km at a third of its stores,
   and a median of 7 other firms within 15 km against 21 overall. Its
   scene-adjusted series will rest on fewer images than the others.
4. **Sentinel-1** needs no such test: one radar scene covers 250 km, so
   every store within 15 km is in it.

## Limits

- Distances are between mapped points (store building or node), not lots.
- The 24,529 stores added from All The Places on 23 December 2026 are not in
  these figures.
- Stores missing in OpenStreetMap lower the shares (`datasets/README.md`,
  "Limits"); stores closed but still mapped raise them.
- "Same capture date and vendor family" is taken as the same image. Two
  passes of one vendor on one day would be counted as shared.
- Below 1 km the two existing metadata sets hold 4 pairs each; beyond
  1 km the two-firm sample holds 4 pairs. The fall with distance rests on
  the existing sets, that is on pairs of stores of the same three chains.

## Reproduce

```bash
python3 pairs.py geometry
python3 ../imagery_density/measure_density.py \
    --stores data/pairs_sample_stores.csv \
    --out data/pairs_scenes.csv --status data/pairs_status.csv
python3 pairs.py scenes
python3 pairs.py within ../imagery_density/data/scenes.csv
python3 pairs.py within ../validation/data/king_soopers_scenes.csv
python3 -m unittest discover -s tests
```
