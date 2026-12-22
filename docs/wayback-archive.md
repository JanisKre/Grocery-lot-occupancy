# Esri World Imagery Wayback: what the archive is, and its terms

The app and the feasibility measurements in `research/` read the public
Wayback archive of Esri World Imagery. This note holds what was checked about
it. How the app uses it is in [imagery-sources.md](./imagery-sources.md).

## The archive

- A Wayback release is a publication date of the whole basemap. One release
  mixes many capture dates. Capture date, resolution, positional accuracy and
  provider come per point from the release's metadata layer (`SRC_DATE`,
  `SRC_RES`, `SRC_ACC`, `NICE_NAME`, `NICE_DESC`).
- There are about 200 releases since 20 February 2014. The image at one point
  changes far less often, and one satellite pass can appear under several
  collection names. Distinct captures are therefore fewer than changed tiles.
- An image is published long after it was taken: a median of 374 days at the
  300 sampled stores (`research/imagery_density/README.md`). Whoever looks at
  a quarter before its earnings report usually cannot have seen it.
- Some capture dates of survey flights are nominal, the first of a month or
  of a year.
- Stated horizontal accuracy: aerial surveys well under 1 m, satellite scenes
  5 to 10 m.

## Terms

- World Imagery is under Esri's Master License Agreement and "not intended to
  be used to export tiles for offline". Esri's sheet of permitted uses grants
  tracing and validating vector data; everything else falls under the
  agreement.
- Whether automated counting on these images and passing on the counts is
  allowed is **not settled**. A page of Esri's on automated extraction could
  not be opened when this was checked (December 2026).

Consequence, until Esri answers in writing: Wayback serves feasibility work
and piloting. Counts made on it may be looked at in the app. Exports leave
them out unless the user asks for them, and then every row says "pilot only,
not for publication". No counts derived from it are published.

## Sources

- World Imagery item with licence text:
  <https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9>
- Esri, World Imagery: uses permitted:
  <https://www.arcgis.com/home/item.html?id=8e90a00a0a6845a49262e0b756f57a10>
- Esri Community, Wayback imagery and metadata:
  <https://community.esri.com/discussion/1696060/wayback-imagery-and-wayback-metadata-do-not-tally-any-explanation>
