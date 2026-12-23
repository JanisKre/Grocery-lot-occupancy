# Sentinel-1 index: protocol for a quarterly change per chain

Written on 23 December 2026, before any radar pixel of this panel was
read. Read before: the catalogue, and the pixels of the closing-day pilot
at 67 Costco stores (`../sentinel1_pilot/`), whose noise shaped the
minimum numbers here. No sales figure, estimate or share price was read.

Marks as in `../SPECIFICATION.md`: **[K]** general knowledge, to be
confirmed at the source; **[D]** a choice of this draft. All bars are
drafts; the owner decides.

This is a measurement of its own, in decibels. It is never added to,
averaged with or substituted for vehicle counts or ΔFill.

## Panel

- **Candidates**: the stores of `datasets/data/retail_stores_us_all.csv`
  (locations from OpenStreetMap).
- **Neighbours [D]**: a store with a store of another candidate firm
  within 300 m is left out, because the outline rule below would give both
  the same lot. Shops outside the list are not seen by this rule.
- **Order [D]**: per firm one random order of the remaining stores (seed
  20261221). The panel is the first *n* of that order, so that it can grow
  without changing the stores already in it. It is not stratified by
  region; it is not the confirmatory panel of the specification.
- **Lot and roof**: the pilot's rule (`../sentinel1_pilot/PROTOCOL.md`,
  "Sample"): mapped surface parking with its centroid within 300 m, less
  buildings; at least 100 lot and 50 roof pixels of 10 m. Stores below
  that are dropped, not replaced, and their number is reported.

## Passes

- Sentinel-1 RTC, VV, 1 January 2016 to 30 September 2026.
- **Evening passes only** (ascending, about 18:00 local solar time).
- **One orbit per store [D]**: the ascending relative orbit with the most
  passes, the lower number on a tie. Only passes of one relative orbit are
  ever compared: the viewing angle is then the same.
- A pass counts if at least 90 % of the lot pixels and of the roof pixels
  hold a valid value.
- **Holidays [D]**: left out for every chain alike, on both sides of a
  comparison: New Year's Day, Easter, Memorial Day, Independence Day,
  Labor Day, Thanksgiving and the day after, 24, 25 and 31 December. On
  these days stores are closed, close early or are unusually full. The
  chains' own closing days are not needed, since none is used.
- **Snow, rain and ice**: the archive carries no weather. Two safeguards
  [D]: the roof of the same pass is subtracted, and a pass is dropped if
  its roof is more than 3 dB away from the median roof of that store and
  orbit. The rule reads the roof only, so it cannot select on cars. A wet
  or snowy lot under a normal roof stays in. Repeated without the first
  and last calendar quarter of the year as a robustness measure.

## Signal and aggregation

1. **Pass**: *y* = lot (dB) − roof (dB), each 10 · log₁₀ of the mean linear
   backscatter.
2. **Store-quarter**: passes on a local day within the firm's fiscal
   quarter (`../outcomes/data/fiscal_periods.csv`), split into Monday to
   Friday and Saturday to Sunday **[D]**.
3. **Same-store change**: per day type the mean of the quarter less the
   mean four fiscal quarters earlier. The day types are averaged with
   weights *n·m/(n+m)*, *n* and *m* being the passes on either side; a day
   type missing on one side is left out. Each side needs at least **3
   passes [D]** in the day types used. (With a 12-day repeat, seven passes
   fall on seven different weekdays, so a full quarter is nearly balanced;
   the split covers the rest.)
4. **Firm-quarter index, ΔS1**: the mean of the same-store changes, equal
   weights **[D]**, in dB. Empty below **30 stores** or **10 different
   pass dates [D]**.

**Standard error**, clustered by store and by date: V = V(store) +
V(date) − V(store and date). V(store) comes from the spread of the
same-store changes. V(date) sums, per date, every pass's weight in the
index times its deviation from its store's mean on that side, scaled by
√(n/(n−1)), and squares the sums. If V is not above the larger of the two,
the larger is used. What moves all stores for a whole quarter (a wet
season, a change of the sensor) is **not** in this standard error.

The same shift hits every chain in a quarter. It leaves only in the
comparison between chains, which is what the segment × calendar-quarter
effects of the specification do. A single chain's ΔS1 is no evidence.

## Placebos

1. **Roof**: ΔS1 of the roof alone, same passes. Should be near zero; what
   it shows is weather and sensor.
2. **Morning**: ΔS1 from descending passes (about 06:00), before most
   customers. The pilot found a small drop on closing days also in the
   morning (−0.34 dB), so it is expected to be small, not zero.

## Validation: King Soopers strike of February 2025

The first test of a *change against a year earlier* with a known cause.
Strike window 6 to 17 February 2025 (12 days, one repeat cycle). **[K]**
for its end and for which stores were on strike: both must be settled
before the test is run (`../validation/README.md`). Until a list exists,
all King Soopers stores count as on strike, which weakens the estimate.

- **Stores**: King Soopers (`../validation/data/king_soopers_stores.csv`).
  **Controls [D]**: stores of the candidate firms outside food and
  consumables within 15 km of one. No grocer, club or Walmart: they may
  gain the customers the strike costs.
  All ascending orbits, each compared with itself, then averaged per
  store. The 300 m neighbour rule applies to both groups.
- **Per store**: (window − surroundings) less the same a year (364 days)
  earlier. Surroundings: passes 1 to 36 days before the window and after
  it. The window needs one pass, the surroundings two, in each year.
- **Estimate**: mean over King Soopers less mean over the controls.
- **Inference [D]**: two or so pass dates carry the whole estimate, so a
  standard error over stores would be far too small. The estimate is
  ranked among the same statistic for every other 12-day window from
  September 2023 to mid-2026 that touches the strike in no leg. The passes
  read for this are those from 1 August 2022 to 30 September 2026.

**Draft bars [D], not the owner's**: passed if

1. at least 30 King Soopers stores, 30 controls and 40 other windows give
   a value;
2. the estimate is negative and lies in the lowest 5 % of the windows;
3. the roof alone gives an estimate under half its size.

The morning passes are reported without a bar. If the test is not passed,
the index is not used for any outcome. If it is passed, it shows that the
index sees a large local loss of customers, not a change of a few percent.

## When the index may be used

Not before (a) the strike test is passed, (b) the noise arithmetic
(`noise.py`) shows that a realistic change is detectable with the panel
that can be read, and (c) the owner has fixed the bars. The numbers of the
specification for a source (300 in-sample firm-quarters, 20 firms) apply.

## Limits known in advance

- Backscatter against the number of cars is not calibrated. Cars differ in
  what they reflect; so do carts, trailers and seasonal stock on the lot.
- Rebuilding, resurfacing and new solar roofs look like a change.
- Outlines are today's, as mapped; nobody checked them on an image.
- The lot must cover a hectare: many chains drop out altogether.
- Satellites change (1A, 1B, 1C, 1D) within an orbit.
- Evening passes are missing for months or years after December 2021 at
  about one store in ten, by region (`../sentinel1_density/README.md`).
- Easter moves between fiscal quarters.

## Changes after the first pixel was read

None. No pixel has been read.
