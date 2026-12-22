# Sentinel-1 pilot: protocol for the closing-day check

Written on 22 December 2026, before any radar pixel was read. Read so
far: the catalogue (dates and orbits of the passes, `../sentinel1_density/`,
`../validation/`) and the file header of one product. The order is not
evidenced by a commit: nothing of this work was committed when the
measurement ran.

Marks as in `../SPECIFICATION.md`: **[K]** general knowledge, to be
confirmed at the source; **[D]** a choice of this protocol. The bars are
drafts: they are the owner's decision (specification, section 10, item 5).

## Question

Check V2 of the specification, for Sentinel-1: is the radar backscatter of
a store's parking lot lower on a day the store is closed than on
neighbouring days it is open? A closed day against an open day is the
largest change in parked cars a lot can show. If the radar does not see
it, it cannot see a change of a few points of fill. No outcome data are
involved.

## Sample

- **Stores**: the 100 Costco stores of the fixed random sample
  (`../imagery_density/data/stores_sample.csv`). Costco has the most
  closing days and large lots.
- **Lot [D]**: the OpenStreetMap polygons tagged `amenity=parking` whose
  centroid lies within 300 m of the store point, without those tagged
  `parking=multi-storey`, `underground` or `rooftop`. Lot pixels are the
  10 m pixels whose centre lies inside such a polygon and inside no
  building polygon.
- **Roof [D]**: the building polygon that contains the store point, or,
  if none does, the one whose centroid is nearest within 80 m.
- A store enters with at least 100 lot pixels (1 ha) and at least 50 roof
  pixels. The polygons are taken as mapped; nobody checked them against an
  image, and a lot within 300 m may belong to a neighbour.

## Data

Sentinel-1 RTC (radiometrically terrain-corrected gamma-nought, 10 m
pixels, UTM) from the Microsoft Planetary Computer, collection
`sentinel-1-rtc`, 2016-01-01 to 2026-09-30, polarisations VV and VH.
Pixels are read as stored, without filtering or resampling.

**Signal**: *L* = 10 · log₁₀ of the mean linear backscatter over the lot
pixels, in dB. A pass counts if at least 90 % of the lot pixels hold a
valid positive value. The same for the roof.

## Events and references

- **Local day** of a pass: its UTC time plus longitude ÷ 15 hours.
- **Closing days [K]**: Easter, Memorial Day, Independence Day, Labor Day,
  Thanksgiving and Christmas Day (`../validation/windows.py`).
- **Event**: an evening pass (ascending orbit, about 18:00 local solar
  time) on a closing day that falls on Monday to Friday. On Saturdays and
  Sundays Costco closes at 18:00 **[K]**, so the lot empties at pass time
  on any weekend; closing days on a weekend (every Easter) are secondary.
- **Eligible reference**: a pass of the same store and relative orbit on
  Monday to Friday that is not a closing day and not 1 January.
- **References of an event**: the two nearest eligible passes before it
  and the two nearest after it, each at most 30 days away. They are
  chosen from the catalogue; a reference whose pass does not count (see
  "Signal") is dropped, not replaced. An event needs at least two.
- Two products of one pass over a store (the store lies where two slices
  overlap) are one pass: the first by product name that counts is used.
- ***d*** = *L*(event) − mean *L*(references), in dB.

## Test

The mean of *d* over all events, VV, with a standard error clustered by
store and by event date (two-way) and a 95 % interval from the
t-distribution with (smaller number of clusters − 1) degrees of freedom.
Hypothesis: the mean is negative.

Placebos, same estimator:

1. **Roof**: *d* over the roof pixels of the same passes. Cars do not
   park there; rain, snow and the sensor act on both.
2. **Pseudo-event**: for each event the second eligible pass after it
   in the same orbit, at most 60 days later, with its own references by
   the same rule. An open weekday against open
   weekdays.
3. **Morning**: descending passes (about 06:00 local solar time) on
   closing days from Monday to Friday, with references by the same rule.
   The lot is empty at that hour on any day.

**Draft bars [D]**: the check is passed if the 95 % interval of the mean
of *d* (lot, VV, events) lies below zero, and each placebo either has an
interval that includes zero or an estimate smaller in size than half the
event estimate. Anything else is reported as not passed. The result is
reported whatever it shows.

## Also reported, without a bar

- The same with VH; closing days on weekends; each holiday on its own;
  lot minus roof.
- The standard deviation of *d* over the pseudo-events: the noise of one
  pass against its neighbours. The event estimate divided by it says how
  many passes a full-lot change stands out by, and hence how small a
  change a quarter of about seven passes could show. This is a
  description, not a test.

## Limits known in advance

- Pixels are 10 m apart and the resolution is about 20 m: the lot edge
  mixes with the building, trees and the road. The lot polygons are not
  eroded.
- Thanksgiving and Christmas fall in the snow season; snow and rain
  change the backscatter of asphalt. The roof placebo and the morning
  placebo are there for this, but a roof is not asphalt.
- The days before Thanksgiving and Christmas are the busiest of the
  year: a reference among them makes the drop larger than against an
  ordinary day.
- One hour of the day. A lot that passes here is shown to differ between
  closed and open at about 18:00, nothing more.
- Passing says nothing about year-over-year changes of a few points of
  fill; that is the next test and needs its own protocol.

## Changes after the first pixel was read

None.
