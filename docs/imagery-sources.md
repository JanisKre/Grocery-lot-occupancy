# Imagery sources

| Source | Resolution | Capture date | Use |
| --- | --- | --- | --- |
| Esri World Imagery Wayback | 0.3–0.6 m satellite, finer where Esri uses aerial surveys | per place, from Esri's metadata | image series; pilot only ([terms](./wayback-archive.md)) |
| Esri World Imagery (current) | as above | as above | map background |
| Your own WMS or XYZ service | as you state it | none | map background |

Code: `desktop-app/src/shared/imagery-sources.ts`,
`desktop-app/src/shared/imagery-wayback.ts`,
`desktop-app/src/main/services/imagery/`.

## Wayback

- `waybackconfig.json` lists the versions with their publication date. The
  tilemap service says which version changed the tile at a place, so there is
  one request per change, not one per version. Up to six stretches of the
  archive are searched at once.
- Date, resolution, accuracy and provider of an image come from the metadata
  service of its version. That service is slow at times, so the list of
  images appears first and the dates follow.
- At 300 sampled stores the archive holds about 0.3 images per store and year
  that the study can use (`research/imagery_density/README.md`). Fewer than 30
  comparable stores per quarter is therefore the normal case, not an error.

## Your own source

An HTTPS address with `{z}/{x}/{y}` or `{bbox-epsg-3857}`. It is checked when
saved, never points at this computer or a private address range that the app
refuses, and follows no redirect. Where it has no image, the map shows Esri
and says why. A tile service states no capture date, so its images cannot
enter a fiscal quarter; dated imagery would need its own connection.

A key inside the address is stored with the other settings, not in the
keychain.

## What every count keeps

Source, capture date and where it comes from, publication date, resolution,
zoom, attribution, share of tiles loaded, roof mask, detector, version and
threshold.
