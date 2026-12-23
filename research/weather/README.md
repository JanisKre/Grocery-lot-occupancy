# Weather on the day of the image

`weather.py` gives every store and capture day precipitation, highest and
lowest temperature, fallen and lying snow from NOAA's GHCN-Daily. It is a
proposed **robustness check**, not part of the primary measure: no figure of
the study uses it yet.

```bash
python3 weather.py --images images.csv --out weather.csv --plan   # counts requests only
python3 weather.py --images images.csv --out weather.csv
python3 -m unittest discover -s tests
```

Input is the images file of `../measurement/fill.py`. Each value carries its
station, the distance and whether the station's day runs from midnight to
midnight. Answers are cached in `cache/` (not committed); `retrieved_on` in the
output is the day of the download.

Tried on 23 December 2026 with two stores on one day (four requests). No
weather was fetched for the study's stores.

## Limits

- The nearest station within 40 km, not the lot. Height is not compared, so a
  store below the mountains can get a station far above it.
- Observer stations mostly read in the morning; "their" day is largely the day
  before. These values are marked `observer` and should be tested apart.
- A day's total does not say whether it rained before the late-morning image.
- Images exist mostly for clear skies, so rain at the time of the image is
  rare; what remains is the effect of the hours before and of lying snow.

Source: NOAA NCEI, Global Historical Climatology Network Daily,
https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily
