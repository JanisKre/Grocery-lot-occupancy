# Measurement: from counts to ΔFill

`fill.py` turns vehicle counts per store-image into the study's regressor,
the year-over-year change of the fill rate per firm and fiscal quarter
(`../SPECIFICATION.md`, section 4, "Aggregation" and "Two further
measures").

```bash
python3 fill.py --images images.csv                    # ΔFill
python3 fill.py --images images.csv --measure scene    # scene-adjusted ΔFill
python3 fill.py --images images.csv --measure off_lot  # placebo
python3 -m unittest discover -s tests
```

Input: one row per included store-image with the columns `store`,
`ticker`, `captured_at`, `scene`, `source_class`, `outline`, `count`,
`capacity`, `lat`, `lon` and optionally `off_lot_per_ha`. Fiscal quarters
come from `../outcomes/data/fiscal_periods.csv`.

`source_class` follows the vendor list of the specification; rows with an
unknown vendor must be removed before, `fill.py` does not check the value.

Output: one row per firm and fiscal quarter with the number of same-store
pairs, ΔFill in percentage points of capacity and its standard error. Below
30 pairs ΔFill is empty.

Rules the code enforces:

- An image belongs to the fiscal quarter whose end is the first on or
  after its capture date.
- A pair needs the same store, outline and source class in the quarter four
  fiscal quarters earlier (52 or 53 weeks). A missing quarter end gives no
  pair.
- A store with a pair in both source classes counts once, with the mean.
- `scene`: a store-image keeps its fill less the mean fill of other firms'
  stores in the same scene within 15 km, and is dropped without such a
  store.

Not there yet:

- The export of store-images from the app's image series (the app stores
  the vehicles per scene; a CSV export with these columns does not exist).
- The adjustment for weekday and holiday windows. It needs the first US
  counts and is fixed in the measurement protocol.
- No US count exists: the module is tested on constructed data only.
