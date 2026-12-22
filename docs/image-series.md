# Image series of a store

One image is one moment of one day. The image series of a store counts every
archived image of its parking lot once and keeps what the detector found, so
the fill rate can be followed over the years.

Code: `desktop-app/src/shared/image-series.ts` and
`desktop-app/src/main/services/image-series/`.

## Scanning

1. **Find the images.** Every version of Esri World Imagery Wayback in which
   the lot changed, at two zoom levels.
2. **One record per capture.** Esri files one satellite pass under several
   names and dates of publication. Capture day and operator identify it; the
   sharpest copy is counted, and its earliest publication date is kept,
   because that decides whether anybody could have known the image in time.
3. **Count.** The detector runs once per image and its boxes are stored at
   every threshold ([detection-benchmark.md](./detection-benchmark.md)). A new
   outline or threshold then needs no second run.
4. **Stop and resume.** Images already counted are kept. A failed image says
   why and can be repeated.

Without the detector model nothing is counted. The app never replaces a count
with an estimate.

## The outline

The outline comes from the parking areas in OpenStreetMap within 15 m of the
store's building, less buildings; multi-storey, underground and rooftop car
parks are left out. Areas closer to another large building are left out too,
and in a row of three or more shops only the area nearest to the store is
proposed. It stays marked "check" until you confirm it on the map. If
OpenStreetMap has none, the app says so and you draw it. A lot that was
rebuilt can have earlier outlines with an end date; an image is counted in
the one valid on its day. A comparison over a change of outline is never
made.

Whether the lot belongs to the store alone is a condition of the study. The
app cannot see that, but it flags lots that probably serve other shops too
and asks about them first ("Check lots"). Until
somebody answers, and after a "No", the store is left out of the quarterly
figures, unless you draw only its own part of the lot. Stores without a
flag that nobody has checked are included and their number is shown. The flags use geometry only, never a
count:

- other buildings within 15 m of the lot add up to a quarter or more of the
  store's floor area,
- three or more shops are mapped in the store's building,
- another store of the bundled list is on the lot, within 15 m of it or in a
  building within 15 m of it, or two stores of the watchlist got the same
  parking area,
- the lot has more than 1,500 spaces (45,000 m²). The limit is a rule of
  thumb: a large supercenter has about 1,100.

## What limits a count

- **Date.** Some aerial surveys carry the first of a month or year instead of
  the day. They are drawn but enter no quarterly figure.
- **Was the store there?** The archive reaches back before some stores were
  built. A near-empty image (fill below 2 %) at the beginning or end of a
  series is held back until somebody has looked at it, if the median fill of
  the store's other usable images is at least 10 % or there are fewer than
  three of them. "Not open yet" leaves out that image and every older one,
  "closed for good" that image and every newer one, "the store was there"
  brings it in. A near-empty image between two fuller ones stays in. Where
  OpenStreetMap states an opening date, images up to 13 months after it are
  left out. Few stores have one, so the weak first months of a new store may
  still count.
- **Position.** Satellite images can be off by 5 to 10 m. The band around a
  count shows how it would move with a shifted lot edge and a threshold 0.1
  higher or lower. It is not a confidence interval.
- **Aerial or satellite.** Only images of the same kind are compared. The
  kind follows from the vendor, from "ortho" in the sensor or collection name,
  or from a list of public survey bodies, never from the resolution. Of 668
  aerial images of the density sample 3 stay unknown and are left out.
- **Repeats.** The same picture published under two dates is recognised by
  the same number of detections and vehicles at every threshold, and counted
  once.
- **Your review.** You can take an image out with a reason (not the lot,
  clouds, snow, building site, miscounted) or enter your own count. Your count
  measures the detector's error; it does not replace the detector's count,
  because a figure must come from one instrument.

## Checking the detector

"Counting accuracy" compares the detector with your hand counts, for aerial
and satellite images apart: bias, mean error and the share within 20 %. From
12 stores per kind the app says whether the bias stays within ±10 % and 80 %
of the images within 20 %. Until then it says how many are missing.
