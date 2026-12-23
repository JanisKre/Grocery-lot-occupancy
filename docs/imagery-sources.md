# Imagery sources

| Source | Resolution | Capture date | Use |
| --- | --- | --- | --- |
| Esri World Imagery Wayback | 0.3–0.6 m satellite, finer where Esri uses aerial surveys | per place, from Esri's metadata | image series; pilot only ([terms](./wayback-archive.md)) |
| Esri World Imagery (current) | as above | as above | map background |
| NAIP (USGS, "USGSNAIPPlus") | 0.3 or 0.6 m aerial | day of the flight, from the USGS catalogue | image series; public domain |
| Your own dated images | as you state it | the day you state | image series; counted only if you state that the licence allows it |
| Your own WMS or XYZ service without a date | as you state it | none | map background |

Code: `desktop-app/src/shared/imagery-sources.ts`,
`desktop-app/src/shared/imagery-wayback.ts`,
`desktop-app/src/shared/imagery-naip.ts`,
`desktop-app/src/shared/imagery-own.ts`,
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

## NAIP

The aerial survey of the US Department of Agriculture, served by the USGS and
in the public domain. Counts on it may be published.

- The catalogue gives flight day, resolution and footprint of every single
  image. The app takes only an image whose footprint holds the whole lot, and
  locks each request to it by number and name, so a picture is never a mix of
  two flights. Tiles without data count as missing.
- The service holds one vintage per state. The two places looked up on
  23 December 2026 had one image each: Columbus, Ohio of 21 May 2023 at 0.3 m,
  and Atlanta, Georgia of 8 October 2023 at 0.6 m. **NAIP alone therefore
  gives no change over a year.** It needs a second aerial image of the same
  store and quarter, for example one of your own.
- Images at 0.6 m are shown and counted but left out of every figure: the
  limit is 0.35 m (`too-coarse`).
- The service is slow: 28 s for a catalogue answer and 10 to 45 s for a
  picture were measured. The app therefore asks for a lot as one picture. The
  map asks tile by tile and fills in slowly.

## Your own dated images

Settings, "Own dated images": one entry per address and capture day, up to 50.
You state the day, the resolution, the kind (aerial or satellite), who took
the image, the licence, and whether the licence allows automated counting and
publishing the counts. `{time}` in the address becomes the day.

- The app cannot check these statements. A wrong day puts the count into a
  wrong quarter.
- Without the permission the images are shown and never counted. An entry is
  not edited: remove it and enter it anew. Entered anew without the
  permission, its counts are hidden; removed, its images are too. The
  counts stay stored and return with the entry. If your image had taken the
  place of an archive image of the same day, count the store again to get that
  one back.
- State who took the image where you can (Maxar, Vexcel, NAIP). The same
  capture in Esri's archive is recognised by operator and day.
- Stores counted before an entry was added are looked up again by the next
  analysis.
- The address is checked like that of the map source below.

## Your own source without a date

An HTTPS address with `{z}/{x}/{y}` or `{bbox-epsg-3857}`. It is checked when
saved, never points at this computer or a private address range that the app
refuses, and follows no redirect. Where it has no image, the map shows Esri
and says why. Its images have no capture date and enter no figure; for that,
add them as dated images.

A key inside the address is stored with the other settings, not in the
keychain.

## What every count keeps

Source, capture date and where it comes from, publication date, resolution,
zoom, attribution, licence as stated, share of tiles loaded, roof mask, detector, version and
threshold.
