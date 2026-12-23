# Image series of a store

One image is one moment of one day. The image series of a store counts every
archived image of its parking lot once and keeps what the detector found, so
the fill rate can be followed over the years.

Code: `desktop-app/src/shared/image-series.ts` and
`desktop-app/src/main/services/image-series/`.

## Scanning

1. **Find the images.** Every version of Esri World Imagery Wayback in which
   the lot changed, at two zoom levels; the NAIP flight of the USGS; your own
   dated images ([imagery-sources.md](./imagery-sources.md)). If the USGS or
   your server does not answer, the store is counted without it, and counting
   that store again asks once more.
2. **One record per capture.** Esri files one satellite pass under several
   names and dates of publication. Capture day and operator identify it; the
   sharpest copy is counted, and its earliest publication date is kept,
   because that decides whether anybody could have known the image in time.
   A capture held by two sources is taken from the one whose terms allow
   publishing counts, unless that copy is coarser. A count made on Esri's copy
   is then made anew on the other one, never just relabelled. NAIP flies a
   place at most once a year, so NAIP images of one year from Esri and the
   USGS are one flight even if their dates differ.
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
OpenStreetMap has none, the app estimates an area (below). A lot that was
rebuilt can have earlier outlines with an end date; an image is counted in
the one valid on its day. A comparison over a change of outline is never
made.

The app asks a public Overpass server first. If none answers within ten
seconds, it reads the vector tiles of the OpenStreetMap Foundation instead and
leaves the servers alone for ten minutes. Tiles without anything around the
store count as no answer, not as an empty map. Both show the same map, and at 13
stores with an outline from both the areas differed by 0.2 % at most. But the
tiles say less, so an outline from them is marked as such
(`detail: "tiles"`):

- The type of a car park is missing. A multi-storey one is recognised only if
  it is also mapped as a building; an underground one can be proposed as a
  lot. Look at the image before you confirm.
- Canopies and filling-station roofs look like any building, so "other
  buildings" is flagged a little more often.
- Opening dates are missing, so the rule on the first 13 months (below) does
  not apply.

The next analysis replaces an outline from the tiles by one from Overpass if
a server answers, unless you confirmed or drew it.

### Spaces on the map

The capacity is always the area ÷ 30 m². Where OpenStreetMap states parking
spaces, the app keeps that number beside it as a check (`mappedSpaces`) and
shows how far the two are apart. It enters no figure. There are two origins:

- `capacity-tag`: the `capacity` written at the parking areas, only if every
  area of the outline has one.
- `counted`: the single spaces (`amenity=parking_space`) whose centre lies in
  the outline, a row with its own `capacity` as that many.

A number is dropped if it leaves less than 15 or more than 60 m² of ground per
space, a factor of two either way: often only the disabled spaces are drawn.
The vector tiles carry neither. For an outline drawn by hand only `counted`
is available, and only while the map's answer for the store is kept (a week).
Outlines read before this existed have no number until they are read again.

### Estimated areas

OpenStreetMap has no parking area next to every store: 8 of 17 sampled stores
had none. The app then takes the ground within 80 m of the store's building
(of its point, if the building is not mapped), less all buildings, and only
half way to the next large building. Above 75,000 m² it takes 60, 40 or 20 m
instead. Where less than 600 m² is left, there is no area and you draw the lot.

So you see the images and the number of vehicles at once, but no more than
that. The area is not the lot: it holds streets, trees and the delivery yard,
and it can cut off the far end of a large lot. It therefore has no capacity
and no fill rate, and its images enter no figure; the sources list counts them
as left out ("lot-estimated").

The area cannot be confirmed as it stands: its capacity would be too high and
the fill rate too low. Draw the lot instead, from the estimated shape or anew,
and it becomes an outline like any other, by hand. The vehicles found are used
again; an image is counted anew only if the new outline reaches beyond it. A
parking area mapped later replaces an estimate where nobody has drawn the lot.

The app keeps why it estimated an area (`estimateReason`):

- `not-mapped`: the map answered and has no lot there. It is asked again after
  30 days, or when you count this one store.
- `no-map-answer`: neither Overpass nor the tiles answered. The area is then a
  circle of 80 m around the store's point.

### When the map does not answer

An analysis does not stop. Stores without a lot get the circle, the images are
counted, and at the end the app says for how many stores the map was silent.
Such a store is unfinished: every later analysis asks for its lot again, and
for the building outlines of images counted without them. Those outlines are
applied to the vehicles already found, so the detector does not run again.
Until then these images enter no figure. A lot you drew is never replaced.

### Shared lots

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
  the day. They are drawn but enter no quarterly figure. The day in the USGS
  catalogue, and the one you state for your own images, is taken as it is.
- **Publication.** The USGS catalogue does not say since when an image is
  public, and your own images have no such date either. They never count as
  known before a quarter was reported.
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
- **Hints, not decisions.** While it scans, the app measures three things in
  the image inside the lot: the share of near-white pixels, the share of
  near-black ones and the contrast. A lot that is at least 40 % white, at
  least 50 % dark or nearly without contrast gets a line in the review form
  ("looks like snow or cloud"). The thresholds are rules of thumb and not
  validated; no image leaves a figure because of them. "Ask the AI model"
  sends the picture of the lot to the model you configured and shows its one
  word (normal, snow, cloud, shadow, construction, not a lot, unclear).
  Nothing is stored and nothing is excluded: you decide. A picture from the
  Esri archive goes only to a model on this computer.

## Checking the detector

"Counting accuracy" compares the detector with your hand counts, for aerial
and satellite images apart: bias, mean error and the share within 20 %. From
12 stores per kind the app says whether the bias stays within ±10 % and 80 %
of the images within 20 %. Until then it says how many are missing.

The column "Range of one count" says how far a single count may be off: the
relative error that 90 % of your hand-counted images stay within (split
conformal, `src/shared/count-validation.ts`). It needs hand counts from 12
stores of that kind of image. It describes one count, is shown only, and
does not enter the standard error of a quarter: that would be a change to
the specification.
