# Study specification

**Status: draft 0.4 of 23 December 2026, not frozen.** The owner freezes it
by recording the commit hash in "Freeze and amendments" below. From then on
every change is entered there with its date and reason, and results that
depend on it are reported as exploratory.

Marks: **[V]** verified at a source on 21 December 2026 (number in
brackets), **[K]** textbook or general knowledge, to be re-read at the
source when the data set is built, **[D]** a design choice of this draft,
**[O]** decided by the owner.

## 1. What has been looked at so far

- Image metadata of 300 stores (`imagery_density/`): dates, resolutions,
  vendors. No tile was downloaded for them and no vehicle was counted.
- Vehicles at a handful of Kroger stores (Ohio, Georgia, Indiana), counted
  on 22 December 2026 as technical trials of the app. No figure was formed
  from them.
- No sales series, no analyst data and no share prices have been loaded.
- Web searches on disclosure practice on 21 December 2026 showed single
  recent figures (Costco's November 2026 comparable sales, Walmart's
  third-quarter comparable sales of fiscal 2027). [V: 3, 4]
- On 22 December 2026: the EDGAR filing index of the 38 candidate firms
  (SIC codes, acceptance times of the earnings 8-Ks, fiscal quarter ends;
  `outcomes/`), store locations from OpenStreetMap (`datasets/`), image
  metadata at further stores (`scene_pairs/`, `validation/`) and the
  Sentinel-1 catalogue at the 300 stores (`sentinel1_density/`). Again no
  tile, no radar image, no count, no sales figure and no price.
- Also on 22 December 2026: Sentinel-1 backscatter of parking lots and
  roofs at 67 Costco stores on closing days and neighbouring days
  (`sentinel1_pilot/`), by a protocol written before the first pixel was
  read. No sales figure and no price.

Nothing in this specification was chosen with knowledge of how fill rates
relate to any outcome. That includes the widening of the primary sample
beyond grocery on 22 December 2026.
Draft 0.4 (23 December 2026) was written with the measurement and test
code, on constructed data and the pilot's radar data; still no sales figure
and no price. Its new choices are marked **[D]** and await the owner.

## 2. Why the design is wider than three chains

A share price is several noisy steps away from a parked car:

```
vehicles → visits → transactions → comparable sales → surprise → return
        H0       H1              H2                H3         H4
```

A correlation between counts and price levels shows nothing: both trend.
Each step is tested on its own, and four changes make each step sharper:

1. **More firms.** Three firms give three clusters; standard errors
   clustered by firm are then meaningless, and listed grocers alone are
   about 13. The primary sample is every listed store-based retailer that
   meets a rule (section 3); the grocery chains are a named subsample.
2. **Transactions before sales.** A lot measures visits, not the size of
   the basket. The first outcome is therefore the growth of comparable
   transactions, which several chains report apart from the average
   ticket; comparable sales come second. Price inflation of a segment is
   removed by segment × calendar-quarter fixed effects.
3. **Competitors in the same scene.** The difference in fill between two
   chains' stores in one satellite pass is free of weather, season, hour
   and image quality, which the density measurement found to be confounded
   with the imagery (`imagery_density/README.md`, "When the images were
   taken").
4. **Validation without market data.** Closed days, labelled images,
   foot-traffic panels and known shocks test the measurement before any
   outcome is loaded (section 7).

## 3. Sample

### Firms

Primary sample: US store-based retailers, grocery and big-box alike
**[O, 22 December 2026]**, as in Katona et al. [V: 1, 2] The rule **[D]**:
every firm that, in a given fiscal quarter,

- has common stock listed on NYSE or Nasdaq,
- is a retailer by the SIC code on its EDGAR record (5200–5999), outside
  automotive dealers and fuel (5500–5599), eating places (5800–5899) and
  non-store retail (5960–5969): there a sale is not a visit to a lot,
- reports comparable (identical) sales for a US segment each quarter,
- has at least 100 US stores with an own customer lot ("Stores" below),
  and
- meets these conditions in at least 8 quarters of the window.

Firms that were delisted or acquired during the window stay in the sample
for the quarters they qualify (no survivorship selection). The own-lot
count is taken from mapped outlines, never from vehicle counts.

Each firm belongs to one **segment [D]**, by the same SIC code:

| Segment | SIC codes | Candidates |
| --- | --- | --- |
| Food and consumables | 5331, 5399, 5400–5499, 5912 | Walmart (WMT), Kroger (KR), Costco (COST), Target (TGT), Albertsons (ACI), BJ's (BJ), Sprouts (SFM), Grocery Outlet (GO), Dollar General (DG), Dollar Tree (DLTR), Weis (WMK), Ingles (IMKTA), Natural Grocers (NGVC), Smart & Final (SFS), Big Lots (BIG), Ollie's (OLLI), Five Below (FIVE), CVS (CVS), Walgreens (WBA), Rite Aid (RAD) |
| Apparel and department stores | 5311, 5600–5699 | Kohl's (KSS), Macy's (M), Dillard's (DDS), J. C. Penney (JCP), Burlington (BURL), TJX (TJX), Ross (ROST) |
| Home and hardlines | every other qualifying code | Home Depot (HD), Lowe's (LOW), Tractor Supply (TSCO), Floor & Decor (FND), Best Buy (BBY), Dick's (DKS), Academy (ASO), Bed Bath & Beyond (BBBY), At Home (HOME), Michaels (MIK), Petco (WOOF) |

The 38 candidates are in `datasets/data/firms.csv`. Their SIC codes were
read from EDGAR on 22 December 2026 (`outcomes/data/firms_edgar.csv`): all
38 pass the SIC condition and fall into the segment shown. **[V: 9]** The
other conditions are not checked yet: comparable sales in every quarter,
the quarters each firm was listed, and the count of own-lot stores. The
candidates are therefore a starting list, not the sample; several will
fail the own-lot condition (mall and power-centre formats). A segment with
fewer than 5 qualifying firms is merged into "home and hardlines". The
final list with first and last qualifying quarter is fixed at freeze.

**Grocery subsample** (secondary, the project's original question): firms
of the primary sample that sell groceries in every store.

### Stores

- Locations from OpenStreetMap by brand tag, **including each firm's
  banners** (Kroger: Ralphs, Fred Meyer, King Soopers, Harris Teeter and
  others; Albertsons: Safeway, Vons, Jewel-Osco and others), mapped to the
  ticker by the banner table `datasets/data/banners.csv`. Retrieved on
  22 December 2026: 68,932 stores of the 38 candidates
  (`datasets/data/retail_stores_us_all.csv`); Kroger 2,581 with its
  banners against 1,211 under `brand=Kroger` alone. Coverage is uneven:
  Dollar General has 11,389 stores mapped of 20,532 in its own store
  locator.
- **Stores missing in OpenStreetMap are added from All The Places [O]**, the
  chains' own store locators (`datasets/data/retail_stores_us_atp.csv`,
  decided on 23 December 2026): 24,529 stores, together 93,461. The rules
  use locations only, no count, sales figure or price (`datasets/README.md`,
  "Filling the gaps"). TJ Maxx, Marshalls, HomeGoods, BJ's, Ingles, Lowe's,
  Weis, Rite Aid, Bed Bath & Beyond and At Home stay as mapped.
- A store enters only with its **own customer lot**: a parking outline
  assigned to this store and to no other retailer. Stores on shared lots
  (strip malls, power centres, enclosed malls) are flagged and excluded
  from the primary measure. This matters more outside grocery: off-price,
  electronics and department stores mostly share their lots. **[K]**
- Outlines are proposed from OpenStreetMap by a fixed geometric rule
  (`docs/image-series.md`). Own-lot status and outline are decided by a
  person who has not seen that chain's counts or returns, and are frozen
  before outcomes are loaded. Flagged stores without a decision are
  excluded. **[D]**
- Where an opening date is known, a store counts from 13 months after it
  (the usual comparable-store rule). **[K]**
- Near-empty images (fill below 2 %) older than the first or newer than the
  last image with 2 % or more are held back until a person has looked at
  them, if the median fill of the store's other usable images is at least
  10 % or there are fewer than three of them. If the store was not open yet,
  that image and every older one are excluded; if it had closed, that image
  and every newer one. The rule uses no price and no sales. All held-back
  images are answered before outcomes are loaded, by a person who has not
  seen returns. Their number is reported per chain and year, and the main
  estimate is repeated with all of them included, because leaving them out
  can bias the change of small or failing stores. **[D]**
- The confirmatory panel is a random sample of stores per firm, stratified
  by census region, seed 20261221, its size set by the power calculation
  (section 6). The app's own draw (equal numbers per chain, no regions) is
  for exploration and is not this sample.

### Period

- Window: fiscal quarters ending 1 January 2017 to 30 September 2026;
  images from 2016 serve as the year-earlier leg.
- **Held-out period [D]**: fiscal quarters ending on or after 1 January
  2025. It is opened once, after the in-sample analysis and its code are
  committed.
- A fiscal quarter is assigned to the calendar quarter that contains its
  midpoint (for time fixed effects and clustering).

## 4. Measurement

The app is the instrument; every rule here is fixed without outcome data.
Details that need the first US counts (outline rules, quality thresholds,
detector and threshold) go into a measurement protocol,
`research/measurement/PROTOCOL.md`, frozen before any outcome is loaded.

### Store-image

- **Count** *c*: vehicles whose centre lies inside the customer-lot outline
  at the fixed threshold, roof mask applied (`deriveOnLot` in
  `desktop-app/src/main/services/image-series/derive.ts`).
- **Capacity** *K*: outline area ÷ 30 m² (a stall with its share of the
  aisle is 28–32 m²). **[K]** One outline per store and period
  (`boundaryPeriods`). Areas the app only estimates because no parking area
  is mapped are not part of any measure; the store enters only once a person
  has drawn its lot. Where OpenStreetMap states parking spaces for the
  outline and they leave 15 to 60 m² each, that number is recorded beside
  *K*. It never replaces *K* in the primary measure; a robustness run may
  use it with the same origin on both sides of a pair. **[D]**
- **Fill rate** *f = c / K*.
- An image is included if its resolution lies inside the range the
  detector was validated for (0.35 m or finer for the current model), its
  capture date is a real day (dates on the first of a month count only if
  the source confirms them), `tileCoverage` is at least 0.95, the quality
  record shows no snow or cloud over the lot, and the store was open that
  day. One record per scene (`sceneKey`, `distinctScenes` in
  `desktop-app/src/shared/image-series.ts`).
- **Source class** is set by vendor. Satellite: Vantor, Maxar,
  DigitalGlobe, Airbus. Orthophoto: NAIP/USDA, Vexcel, Nearmap,
  EagleView/Pictometry, Hexagon, Keystone, state, regional and county
  surveys, and Microsoft (all 293 of its images in the density sample name
  the aerial camera UltraCam). An image also counts as orthophoto if its
  sensor or collection name contains "ortho" (not "orthorectified").
  Images of any other vendor are excluded and
  their number is reported.
- Provenance per count as required by `CLAUDE.md`: source, capture date,
  resolution, detector version, threshold, limitations.

### Detector

Version and threshold are chosen on a US label set (sites × dates, both
orthophoto and satellite scenes) by the mean absolute error of the count
against the labels, per source class. The threshold is chosen on half of the labelled sites and
reported on the other half (`training/us_plan.py`,
`training/us_report.py`). All images of a study are counted with one
detector. A later detector change is an amendment.

### Adjustment for the day

Images fall on arbitrary weekdays and partly in holiday weeks. *f* is
regressed on weekday × firm, a fixed list of US holiday windows, source
class and store fixed effects, on all included store-images; the adjusted
fill is the residual plus the store effect. The capture hour is unknown
(satellite passes are in the late morning) and is not adjusted.

Holiday windows **[D]**: Thursday before to Monday after Easter; Friday
before to Memorial Day and to Labor Day; 2 to 5 July; Saturday to Wednesday
before Thanksgiving; Thanksgiving to Sunday; 18 to 24 December;
25 December; 26 December to 1 January. An effect is estimated only from
10 stores with an image inside and outside the group, on 5 different days;
images whose effect cannot be estimated are excluded. Implemented in
`measurement/fill.py` (`--measure day`) and in the app, where the
unadjusted fill is the default view.

### Aggregation

1. **Store-quarter**: mean adjusted fill of the store's images captured
   within the firm's fiscal quarter, on or before its last day.
2. **Same-store change**: store-quarter minus the same store's value four
   fiscal quarters earlier. Both legs must use the same outline and the
   same source class (orthophoto or satellite); a difference between an
   orthophoto count and a satellite count is never formed
   (`docs/detection-benchmark.md`, "What was measured"). A store with a
   pair in both source classes counts once, with their mean.
3. **Firm-quarter, ΔFill**: capacity-weighted mean of the same-store
   changes, in percentage points of capacity. Missing if fewer than
   **30 pairs** exist. The standard error of the mean is kept.

Steps 1 to 3 and the two further measures below are implemented in
`measurement/fill.py`; fiscal quarters come from the report dates of the
10-Q and 10-K filings (`outcomes/data/fiscal_periods.csv`).

### Two further measures

- **Scene-adjusted ΔFill** (secondary): before step 1, each store-image
  fill is reduced by the mean fill of other sample firms' stores in the
  same scene within 15 km. Needs at least one such store.
- **Off-lot count** (placebo): vehicles per hectare in the same capture
  outside the store's outline and outside any mapped parking area,
  aggregated by the same three steps. It moves with image quality and
  season but not with the store's trade.

## 5. Outcomes

All from primary filings on SEC EDGAR (the earnings release, exhibit 99.1
of the 8-K), hand-collected into a CSV with the accession number and the
download date per value, checked by `outcomes/validate.py`. Revenue comes
from EDGAR's XBRL data; `outcomes/fetch_revenue.py` refuses to run before
the freeze.

| | Variable | Definition |
| --- | --- | --- |
| Y1 | Transaction growth | Year-over-year growth of comparable transactions (traffic) of the US segment, in percent, as reported. Only firms that state a number in every quarterly release (Walmart U.S. [V: 4]; Target, Home Depot, Lowe's and others [K]); the list is in `research/outcomes/disclosure.csv` and is fixed at freeze |
| Y2 | Comparable sales growth | Year-over-year growth of comparable (identical) sales of the US segment, excluding fuel where the firm sells it, in percent, as reported |
| Y3 | Revenue surprise | Standardised unexpected revenue: revenue per week minus revenue per week four quarters earlier, minus the mean of that difference over the previous 8 quarters, divided by its standard deviation over those quarters **[K]**. Revenue as first filed; both quarters of a change use the same XBRL concept; a fourth quarter not filed separately is the annual figure less nine months; all eight earlier changes are required **[D]** |
| Y4 | Announcement return | Sum over trading days −1 to +1 of the firm's return minus the market return. Day 0 is the first trading day on which the market could react: the day of the 8-K's acceptance time, or the next trading day if it was accepted after 16:00 Eastern |

- Y1 is the outcome closest to the measurement and the first test. It
  exists for fewer firms than Y2, and a firm that stops or starts
  reporting it enters only for the quarters it reports.

- Revenue per week, because quarters have 12, 13, 16 or 17 weeks
  depending on the firm and year. **[K]**
- Market return: the daily market factor plus the risk-free rate from the
  Kenneth R. French data library. Share prices: total-return series from a
  source still to be chosen (section 10).
- Costco also reports net and comparable sales for every retail month
  [V: 3]; these give a monthly version of Y2 for one firm (secondary).
- A daily move above 25 % is checked against a split record before any
  estimate is viewed. Real moves stay in; the number of quarters left out
  for an unresolved move is reported.
- An analyst-consensus surprise replaces nothing: it is a secondary
  outcome if a licensed source is available.

## 6. Tests

### Primary tests

With firm *i*, fiscal quarter *q*, segment *g*, calendar quarter *t*:

| | Regression | Hypothesis |
| --- | --- | --- |
| P1 | Y1 = β₁ · ΔFill + firm effect + segment × calendar-quarter effect | β₁ > 0 |
| P2 | Y2 = β₂ · ΔFill + firm effect + segment × calendar-quarter effect | β₂ > 0 |
| P3 | Y3 = β₃ · ΔFill + segment × calendar-quarter effect | β₃ > 0 |
| P4 | Y4 = β₄ · ΔFill + segment × calendar-quarter effect | β₄ > 0 |

- Only images captured on or before the quarter's last day enter ΔFill.
- The segment × calendar-quarter effect removes what the chains of a
  segment share in a quarter: the segment's price inflation, the pandemic
  (which emptied department stores and filled grocers), the weather of a
  season. One β per test for all segments: the claim is about parking
  lots, not about a sector.
- P1 runs on the firms that report Y1; where a segment has fewer than
  three of them in a quarter, P1 uses the calendar-quarter effect alone
  for that segment.
- Tests are two-sided at 5 %, with Holm's correction across P1 to P4.
- Standard errors clustered by firm and by calendar quarter are reported.
  Because the firms are still few for cluster-robust inference, the
  decision rests on the p-value of a wild cluster bootstrap by firm
  (9,999 draws, fixed seed; Rademacher weights, Webb weights below
  12 firms). **[K]** It uses the t statistic clustered by firm. In
  simulation it rejects a true null in 4.5 to 5.8 % of panels with
  25 firms but in 7.8 % with 9 (`analysis/README.md`); below 12 firms the
  two-way clustered t is reported beside it. **[D]**
- **A link counts as confirmed [D]** only if its in-sample test
  rejects after Holm's correction with a positive estimate and the held-out estimate has the same sign with
  a 90 % interval that excludes zero. Everything else is reported as not
  confirmed, with the estimate and its interval.
- All four are reported whatever the first one shows.

### Secondary analyses (named now, reported as secondary)

- Costco's monthly series of Y2; the average ticket (Y2 less Y1) as the
  outcome, where ΔFill should show nothing.
- Scene-adjusted ΔFill in place of ΔFill.
- Portfolio: per calendar quarter, mean Y4 of the top third of firms by
  ΔFill (less its segment's mean) minus the bottom third; mean and
  t-statistic over quarters.
- Return from the day after the quarter's end to day −2 (is the
  information in the price before the report?) and from day +2 to +60.
- Equal weights; weights by the number of pairs; quarters dropped if
  either leg lies between 1 March 2020 and 31 May 2021.
- Scenes up to 0.50 m with a detector retrained and validated for them.
- The grocery subsample; each segment on its own; calendar-quarter effects
  in place of segment × calendar-quarter effects.
- ΔFill without the adjustment for the day; census regions weighted by
  store count (missing below 5 pairs in a region). **[D]**
- ΔFill without images on days with precipitation or lying snow
  (GHCN-Daily, `weather/`). **[D]**

The app's link-by-link table is descriptive: it removes calendar-quarter
means only and does not replace P1 to P4.

### Placebo tests

1. P1 to P4 with the off-lot count in place of ΔFill.
2. ΔFill of another firm of the same segment and calendar quarter,
   assigned at random (9,999 permutations, fixed seed): the position of
   the true estimate in that distribution. No firm keeps its own value.
3. Y4 measured around the trading day 30 days before the announcement.
4. ΔFill two years later in place of ΔFill. **[D]**

### Power and the decision to run

Before any pairing of fill and outcome: the number of firm-quarters with
at least 30 pairs, in-sample and held-out, the sampling error of ΔFill,
and the smallest effect detectable with 80 % power. The dispersion of the
outcomes alone may be used for this. **[D]** The confirmatory tests run on
an imagery source only if it gives at least 300 in-sample firm-quarters
from at least 20 firms; otherwise the study on that source is reported as
not feasible. P1 and the grocery subsample each need 100 in-sample
firm-quarters from 8 firms; if P1 falls short it is reported as not
feasible and Holm's correction covers the remaining tests.

## 7. Validating the measurement (H0)

Run before outcomes are loaded; bars are set in the protocol before the
first of these is run.

| | Check | What it shows |
| --- | --- | --- |
| V1 | Counts against hand labels, per source class | Error and bias of the detector on US scenes, per resolution band, with the slope of measured on true fill. Draft bars **[D]**: 95 % interval of the bias within ±10 %; 80 % of images within 20 %; slope at least 0.8. No labels exist yet |
| V2 | Images taken on days a chain is closed (Christmas Day; for Costco also Easter, Memorial Day, Independence Day, Labor Day and Thanksgiving; for Walmart Thanksgiving from 2020 **[K]**) | Fill must be near zero; what remains is staff, abandoned cars and false positives |
| V3 | Store-week fill against visits from a mobile-device panel (Advan via Dewey, 2019 onwards, academic use only [V: 7]) | Whether fill tracks visits within a store, and whether ΔFill tracks the change in visits per firm-quarter |
| V4 | Known shocks: the King Soopers strikes from 12 January 2022 (about ten days) and from 6 February 2025 [V: 5]; hurricane closures: landfalls of 96 kt or more on the US mainland since 2016 (HURDAT2), stores within 100 km, one day before to three days after **[D]** (`events/`) | Fill at affected stores against the same stores a year earlier and against competitors in the same scene, if images exist in the window |

What the archives hold for V2 and V4 (`validation/README.md`, measured on
22 December 2026, metadata and catalogue only):

- V2 on Wayback: 9 usable images on closing days at 100 Costco stores
  (about 58 at all stores), none at 100 Walmart and 100 Kroger stores.
- V4 on Wayback: no usable image at 117 King Soopers stores in either
  strike window. One 0.5 m pass of 20 January 2022 covers 16 stores,
  without an image of the same store a year apart.
- Sentinel-1, evening passes: 658 on closing days at 100 Costco stores,
  183 at Walmart, 137 at Kroger; 212 at all 117 King Soopers stores in
  February 2025, one per store with a pass in the same orbit a year
  earlier; none in January 2022.

V2 has been run for Sentinel-1 at Costco (`sentinel1_pilot/README.md`,
22 December 2026): on weekday closing days the lot's backscatter is
1.30 dB lower than on neighbouring open weekdays (95 % interval 1.01 to
1.60 dB; 314 store-days, 60 stores), the roof does not change (+0.02 dB)
and open weekdays do not differ from their neighbours (−0.08 dB). The
bars it passed are drafts of that protocol **[D]**, not yet the owner's.
The whole closed-to-open difference is 1.2 times the noise of one pass:
the check shows that the radar sees parked cars, not that it resolves a
change of a few points of fill.

**Pre-test with visits [D]**: P1 is run in-sample with the change in
visits in place of ΔFill. A panel of visits is close to an ideal vehicle
counter; if it does not predict comparable sales, buying imagery is not
justified. It is run with Y1 and with Y2, on the primary sample and on
the grocery subsample. This test uses Y1 and Y2 in-sample only, never
returns and never the held-out period, and its result is reported
whatever it shows.

## 8. Imagery

A source qualifies for the confirmatory study if images are dated to the
day, its licence allows automated counting and publishing the derived
counts, and its resolution lies inside the detector's validated range.

**Selection is not ours [D]**: per store and fiscal quarter a target date
is drawn in advance (fixed seed); the eligible image nearest to it enters
the primary measure, all eligible images a robustness measure.

| Source | Use | Reason |
| --- | --- | --- |
| Esri Wayback | Pilot, V1, V2 | About 0.3 usable images per store and year, published a median 374 days late, licence for counting open; nothing derived from it is published (`CLAUDE.md`) |
| Purchased archive scenes (0.3–0.5 m) | Confirmatory | Fixed panel of stores and dates; cost and licence to be settled |
| PlanetScope (about 3 m, daily) | Candidate | No single vehicles; occupied share of the lot. Free research tier of 3,000 km² per month, non-commercial [V: 8] |
| Sentinel-1 radar (about 20 m, free) | Candidate | Occupancy from backscatter, validated against cameras and applied to 250 French retail car parks [V: 6]. Measured at the 300 stores (`sentinel1_density/README.md`): a median of 7 passes per quarter in one viewing geometry, 36 to 37 of 39 quarters paired a year apart. Every pass is at about 06:00 or 18:00 local solar time, and about one store in ten has no evening pass for months or years after December 2021 |
| NAIP aerial (public domain, every 2–3 years) **[K]** | Outlines, V1 | Too sparse for a series. The app reads it from the USGS service: flight day and resolution per image, admissible at 0.35 m or finer, publication date unknown. Two places checked showed one vintage each, so a change needs a second orthophoto |
| Own dated imagery | Candidate | Day, resolution, class, vendor and licence as stated by the user; counted only where the licence is stated to allow it |

A source that does not count single vehicles is a different measurement:
it needs its own protocol and its own H0 checks; sections 3, 5 and 6 apply
unchanged. For Sentinel-1 the first such check, V2, is passed at Costco on
draft bars (section 7). The next is a year-over-year change against a
known change in visits; it needs its own protocol and no outcome data.
That protocol is a draft (`sentinel1_index/PROTOCOL.md`). On the pilot's
noise, a chain-quarter of 600 stores could at best show a change of about
30 % of the closed-to-open difference (22 to 25 % for the lot without the
roof). The index is therefore no candidate for the confirmatory tests
unless the strike test and a larger noise sample show otherwise. It is
reported in dB and never combined with ΔFill.

One capture held by several sources counts once; the copy cleared for
publication is used unless it is coarser.

The scene-adjusted measure needs another firm's store in the same image.
By location 75 % of the 68,932 OpenStreetMap stores have one within 1 km, 92 % within
5 km and 97 % within 15 km. In the Wayback metadata of 60 stores and
their nearest store of another firm, the partner is in the same image for
182 of 185 usable images; between stores of one chain the share falls to
four of five at 1 to 5 km and about half at 5 to 15 km
(`scene_pairs/README.md`). Stores that near are often on
one retail site; how many pairs of own-lot stores remain is not known.

## 9. Limits stated in advance

- **Online sales are in the outcome but not on the lot.** Walmart's US
  comparable sales rose 2.9 % in the third quarter of fiscal 2027 with
  about 5.3 points from e-commerce [V: 4]: without it they would have
  fallen. Pick-up cars stand on the lot for minutes, deliveries not at
  all. This biases β₁ and β₂ towards zero and may differ by firm.
- One image is one late-morning moment; fuel-station queues, staff cars
  and neighbours' customers are on some lots.
- The own-lot rule tilts the sample towards stand-alone formats
  (supercentres, clubs, home improvement). Chains that trade mostly from
  shared lots drop out, so the result does not speak for them.
- Store locations exist for all 38 candidates, but the density of images
  is measured at Walmart, Kroger and Costco only, and no store has an
  outline or an own-lot flag yet. Whether any source reaches the
  feasibility threshold for the wider sample is not known.
- OpenStreetMap shows today's stores. Stores closed before 2026 are
  mostly missing, which favours surviving locations, and its coverage
  differs by chain (`datasets/README.md`).
- The day adjustment of section 4 is implemented but untested on real
  counts, and no store-image has been exported from the app.
- Legs of different resolution can create a change in fill where there is
  none: by calculation about 2.8 points at 40 % fill for 0.40 m a year ago
  against 0.30 m now (`docs/detection-benchmark.md`).
- Only one firm is verified to report transactions; P1 needs 8.
- Images from an archive are not tradable signals: Y4 tests whether fill
  carries information, not whether a strategy was available.
- Parking counts were already sold to investors in the years Katona et
  al. study (2011–2017) [V: 1, 2]; a null result on Y4 with a positive P1
  is a plausible outcome and is reported as such.

## 10. Decisions of the owner

Taken:

- 22 December 2026: the primary sample includes big-box retailers outside
  grocery; the grocery chains are a secondary subsample (section 3).
- 22 December 2026: Sentinel-1 backscatter is piloted on closing days
  (`sentinel1_pilot/`).

Open:

1. Imagery source and budget for the confirmatory panel.
2. Start of the held-out period (draft: quarters ending from 2025).
3. Source of share prices (licence, whether raw prices may be committed).
4. Access to visits data (V3 and the pre-test need a Dewey subscription).
5. The bars for V1 to V3, the confirmation rule (section 6) and the
   feasibility thresholds (section 6).
6. The segment table and the SIC exclusions (section 3), in particular
   whether drug stores belong in the sample: their comparable sales are
   mostly prescriptions.
7. For Sentinel-1: whether the draft bars of the closing-day check stand,
   and the reference for the year-over-year test (the King Soopers strike
   of February 2025, or a visits panel), and whether the signal is the lot
   alone or the lot less the roof, to be decided before the panel is read.
8. Closing days per chain and the stores and end dates of the King
   Soopers strikes, from the companies' and the union's statements
   (81 of 102 entries in `events/data/events.csv` are unverified).
9. The choices marked **[D]** that draft 0.4 added.

## Freeze and amendments

| Date | Commit | Change | Reason |
| --- | --- | --- | --- |
| – | – | not frozen | – |

## Sources

1. Katona, Painter, Patatoukas and Zeng, JFQA 60(2), 2025:
   https://www.cambridge.org/core/journals/journal-of-financial-and-quantitative-analysis/article/on-the-capital-market-consequences-of-big-data-evidence-from-outer-space/2F5F99D68D1F8940F61578F198D6C005
2. Berkeley Haas on the same study (press text):
   https://newsroom.haas.berkeley.edu/how-hedge-funds-use-satellite-images-to-beat-wall-street-and-main-street/
3. Costco, November 2026 sales results (secondary coverage):
   https://theshelbyreport.com/2026/12/07/costco-november-comps-rise-9-7-percent-traffic-up-4-6-percent/
4. Walmart, third quarter of fiscal 2027, transactions and average ticket
   (secondary coverage):
   https://theshelbyreport.com/2026/11/19/walmart-u-s-comps-rise-2-9-in-q3-as-e-commerce-grows-23/
5. King Soopers strikes: https://www.supermarketnews.com/retailers/thousands-kroger-workers-strike-jan-12-colorado
   and https://www.cpr.org/2025/02/05/king-soopers-employee-strike-explained/
6. Drouyer and de Franchis, Parking occupancy estimation on Sentinel-1
   images, ISPRS Annals V-2-2020:
   https://isprs-annals.copernicus.org/articles/V-2-2020/821/2020/
7. Dewey Data, terms of academic use (MIT Libraries guide):
   https://libguides.mit.edu/deweydata
8. Planet Education and Research Program:
   https://planet.com/markets/education-and-research/
9. SEC EDGAR, company records and filing index (read on 22 December 2026
   by `outcomes/fetch_edgar.py`): https://data.sec.gov/submissions/
