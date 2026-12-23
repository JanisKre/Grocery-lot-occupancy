# Measurement: from counts to ΔFill

`fill.py` turns vehicle counts per store-image into the study's regressor,
the year-over-year change of the fill rate per firm and fiscal quarter
(`../SPECIFICATION.md`, section 4, "Adjustment for the day", "Aggregation" and
"Two further measures").

```bash
python3 fill.py --images images.csv                    # ΔFill, not adjusted
python3 fill.py --images images.csv --measure day      # adjusted for the day
python3 fill.py --images images.csv --measure scene    # scene-adjusted ΔFill
python3 fill.py --images images.csv --measure off_lot  # placebo
python3 fill.py --images images.csv --weights equal    # robustness
python3 fill.py --images images.csv --weights region \
    --stores ../../datasets/data/retail_stores_us_all.csv \
             ../../datasets/data/retail_stores_us_atp.csv
python3 -m unittest discover -s tests
```

Input: one row per included store-image with the columns `store`,
`ticker`, `captured_at`, `scene`, `source_class`, `outline`, `count`,
`capacity`, `lat`, `lon` and optionally `off_lot_per_ha` and `state` (two
letters, for the regions). Fiscal quarters
come from `../outcomes/data/fiscal_periods.csv`.

`source_class` follows the vendor list of the specification; rows with an
unknown vendor must be removed before, `fill.py` does not check the value.

Output: one row per firm and fiscal quarter with the number of same-store
pairs, ΔFill in percentage points of capacity, its standard error and a 95 %
bootstrap interval over stores (1,999 draws, fixed seed; capacity weights
only). Below 30 pairs ΔFill is empty.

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

- `day`: least squares on weekday × firm, nine fixed holiday windows
  (`HOLIDAY_WINDOWS`), source class and store. An effect needs 10 stores with
  an image inside and outside of the weekday or window, on 5 different days;
  images without a known effect are dropped, never kept unadjusted, and their
  number is printed.
- `--weights region`: capacity-weighted within a census region, regions by
  their number of stores in the lists given; missing if a region with stores
  has fewer than 5 pairs. Stores without a state are not in the weights.

The app calculates the same (`desktop-app/src/shared/analysis/`).
`tests/reference_vector.json` holds constructed images with the results of
this module, and both test suites check against it. After a deliberate change
of the rules, write it again with `tests/make_reference_vector.py`.

Not there yet:

- The export of store-images from the app's image series (the app stores
  the vehicles per scene; a CSV export with these columns does not exist).
- The holiday windows and the two minimums of the day adjustment are drafts,
  chosen without a count; the measurement protocol fixes them.
- No US count exists: the module is tested on constructed data only.
