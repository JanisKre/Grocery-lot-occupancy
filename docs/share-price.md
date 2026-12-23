# Lots and share price: how the figures are made

The page "Result" sets the change in how full a chain's parking
lots are against what its share did. This note gives every rule behind it.
The app describes; the tests of the study are in `research/` and follow
[research/SPECIFICATION.md](../research/SPECIFICATION.md).

Code: `desktop-app/src/shared/analysis/`. The aggregation is the same as in
`research/measurement/fill.py`; two reference cases are tested in both.

## From images to a change in fill

1. **Which images count.** Counted with one detector at one fixed threshold;
   exact capture day; 0.35 m per pixel or finer; at least 95 % of the tiles
   loaded; building roofs masked; the lot has an outline, not just an
   [estimated area](image-series.md#estimated-areas); not taken on a
   day the chain is known to close (see below);
   not a repeat of another image; not taken out by you; known to be aerial or
   satellite, which follows from its vendor; not from the first 13 months of a
   store whose opening date is known; not a near-empty image from before the
   opening or after the closing, nor one still waiting for your answer on that
   ([the rules](image-series.md)); the lot is not shared with other shops, and
   if it looks shared, somebody has answered that it is not. The threshold
   slider on the map and hand counts change nothing here.
2. **Fill rate** = vehicles ÷ capacity. Capacity = area of the outline ÷ 30 m²
   per space including its share of the aisle. It can exceed 100 %. Levels
   are not comparable between chains; changes are.
3. **Fiscal quarter** of the chain, from its SEC filings, not the calendar
   quarter.
4. **Same store, a year earlier.** A store's mean fill in the quarter less its
   mean four fiscal quarters earlier, with the same outline and the same kind
   of image (aerial or satellite). Without both sides the store does not
   count.
5. **Chain and quarter.** The mean of these changes weighted by capacity, in
   percentage points, with its standard error.

| Compared stores | What you see |
| --- | --- |
| 30 or more | the value |
| 5 to 29 | "n of 30" and a hollow point, unless you hide thin quarters |
| 1 to 4 | only the number |

Known closing days: Christmas for Walmart, Kroger, Costco, Target, Dollar
General, Best Buy, Home Depot, Lowe's, Kohl's, Macy's, J. C. Penney, TJX,
Michaels and Petco; Thanksgiving for Walmart since 2020; Costco's other
holidays. Nothing is assumed for the rest. Beyond Walmart, Kroger and Costco
the source is a press list for 2025, taken to hold for earlier years.

The hour of an image is not known.

### Three measures of fill

`AnalysisQuery.measure` says what an image's fill is before step 4. The answer
carries it (`Estimate.measure`, `Provenance.measure`).

| Measure | What it is |
| --- | --- |
| `fill` (default) | as counted, not adjusted for weekday or holiday |
| `day-adjusted` | less the usual effect of the weekday at the chain, of a holiday window and of the kind of image (`day-effects.ts`) |
| `scene-adjusted` | less the mean fill of other chains' stores within 15 km in the same image (`scene-peers.ts`); a level is then a difference and may be negative |

**Day-adjusted.** Least squares of fill on weekday × chain, holiday window,
aerial or satellite, and store, over every usable image of the watchlist; what
is left plus the store's own level is the adjusted fill. The holiday windows
are fixed: Thursday before to Monday after Easter; the Friday before to
Memorial Day and to Labor Day; 2 to 5 July; Saturday to Wednesday before
Thanksgiving; Thanksgiving to Sunday; 18 to 24 December; Christmas Day;
26 December to 1 January. An effect counts as known from 10 stores that have
an image inside and one outside of the weekday (or window), taken on 5
different days: one satellite pass covers many stores, and without the second
rule a "Tuesday" would be that one day. An image without a known effect is
left out (`day-effect-unknown`), never used unadjusted. So with few images
this measure has no value at all. The effects depend on which stores are in the
watchlist, and they come from all images, also in the view "known before the
report"; the limitation `day-effects-in-hindsight` says so.

**Scene-adjusted.** Weather, season, hour and image quality are the same for
both stores. An image without another chain of the watchlist nearby is left
out (`no-scene-peer`), so the watchlist needs several chains in the same
places. An image is known before a report only if its neighbours' images are.

### What a change rests on

- **Interval.** In a quarter's details, 95 % by bootstrap: its stores are
  drawn again 1,999 times with a fixed seed. Stores in one image share its
  day, which this does not know; the true uncertainty can be larger.
- **Other weights.** Every store the same, and census regions weighted by
  their number of stores. The latter is missing if a region with stores has
  fewer than 5 pairs. Sales areas are not in the data.
- **Regions.** Stores with a pair against all stores of the chain *in the
  watchlist*, by census region. Stores without a state count as unknown.

## Returns

| Window | Days | Use |
| --- | --- | --- |
| **Report** (default) | trading days −1 to +1 around the report | the only one with a coefficient |
| Run-up | the day after the quarter's end to day −2 | exploratory, values only |
| Drift | days +2 to +60 | exploratory, values only |
| Quarter | end to end of the fiscal quarter | descriptive; overlaps the images |

- **Day 0** is the day the SEC accepted the report (8-K, item 2.02) in New
  York time. Accepted at 16:00 or later, or on a day without trading, it is
  the next trading day.
- A report belongs to a quarter if it came 1 to 75 days after its end. If
  several fit, you choose; until then the return is missing.
- The window's return is the sum of daily returns, less the market's if you
  imported a market series. Without one it is called the share's own return
  and never "market-adjusted".
- **Missing stays missing.** No price on a day, the same close on every day,
  a trading day missing in one of the two series, a gap of more than 7 days,
  or a jump of more than 25 % that you have not confirmed as a real move gives
  no return, with the reason. Nothing is interpolated. Confirming a move or
  taking it back is recorded with ticker, day and size. Trading days follow the
  calendar of the New York Stock Exchange.

## Hindsight and what was known

Archived images appear a median of about a year after they were taken. "All
images (hindsight)" uses every image; nobody could have traded on it. "Known
before the report" uses only images, on both sides of a comparison, that were
public before the window opened. It does not apply to the fiscal-quarter
window, which overlaps the images. For real chains this usually leaves almost
nothing. An image without a publication date never counts as known.

## Do they go together?

- **One chain**, from 12 quarters: Pearson's r with a 95 % interval (Fisher),
  which assumes independent quarters, and Spearman's rank correlation as a
  check for outliers.
- **All chains**, from 8 chains and 40 chain-quarters: each value less the
  mean of its calendar quarter (at least 3 chains), then Pearson's r. The
  interval comes from leaving out one chain at a time.
- **The verdict** reads only the interval. "Points to a link" if it excludes
  zero, "No clear link" if not, "No verdict yet" with the reason below the
  minimum. In the hindsight view it says for how many of the quarters the
  figures were known before the report.

Every estimate says what its number of quarters can show at all
(`Estimate.power`): the smallest r found four times in five, and the quarters
needed for r = 0.1, 0.3 and 0.5 (783, 85 and 30). With the minimum of 12
quarters only r above 0.73 is. It assumes independent quarters and is
therefore too kind to the estimate over all chains.

### Checks beside the estimate

`robustness`, for one chain and for all. They start from the quarters of the
estimate itself; nothing of the held-out period enters, opened or not.

- **Fill of a later quarter** against this quarter's return: the next quarter,
  and two years later. Fill that lies in the future should show nothing. The
  next quarter may show part of a real link, because fill moves slowly; it
  should be weaker than the estimate, not nothing. One
  year later is not used: that change contains this quarter's fill with the
  opposite sign.
- **Another chain** of the same segment and calendar quarter in the chain's
  place, drawn 999 times with a fixed seed: the range that holds 95 % of the
  draws, next to the estimate's own r over the same quarters. An r inside the
  range is no more than another chain's fill gives.
- **Closing days.** Images taken while the chain was known to be closed: their
  median fill should be near zero, and stands beside the same stores' open
  days. From 10 images on.

Not shown on purpose: p-values, fitted lines, a search for the best lag, a
correlation of price and fill levels, chains ranked by r, buy or sell
wording. With 38 chains, about two would show a "link" at the 95 % level by
chance alone; a single chain's verdict is not a finding. Two things that both rise over the years look related without being
so; that is why changes are compared, not levels.

## The held-out period

The study keeps quarters ending on or after 1 January 2025 untouched for one
final check. For real chains the app shows their fill but not their returns,
and the price line stops at the last quarter before. The drift after a report
of late 2024 is held back too if it runs into 2025. You can open the period;
the app asks first and records that it was opened, when and for which chains.
Day and size of a price move above 25 % from 2025 on are withheld as well,
only their number is shown; for the market series until every chain with
prices is opened. So a move of early 2025 in the report window of a late 2024
quarter cannot be confirmed before the period is opened, and until then that
quarter has no return.
The record cannot be edited and survives a restored backup; only "Delete all
data" removes it, with everything else. Opened quarters never enter a
coefficient.

The specification is a draft and not frozen. Whoever looks at real prices
against real fill turns later changes to it into exploratory ones; the app
says so before the first import.

## Prices

The app ships none. It loads them for every chain of the list and the market
with your own key from one provider:

| Provider | What it needs | Reach |
| --- | --- | --- |
| Twelve Data (suggested) | a free key; 8 requests a minute, 800 a day | up to 19 years are asked for |
| EODHD | a paid plan; the free key covers one year | everything it has |

Both give closes adjusted for splits and dividends. From Twelve Data only US
listings in US dollars are taken, since a ticker that is no longer used in the
US can be another firm's elsewhere, and the current day is left out, because
its close is not final. The shares of chains that are no longer listed are
usually missing there. A CSV file (date, close, adjusted close) is the other
way. A series is always replaced as a whole.

Looked at on 23 December 2026 and not used: Tiingo (its free plan forbids
storing the data), Alpha Vantage (adjusted closes only in paid plans), Yahoo
Finance (its terms forbid automated access) and Stooq (reported to ask for a
key behind a captcha). Twelve Data allows storing for one's own use but refers
to time limits in its documentation, where none was found; read its
[terms](https://twelvedata.com/terms) before you use the prices for more than
your own work.

Source, retrieval date, file hash and whether it is adjusted are kept with
it. Exports contain returns, not prices.

## Example data

Ten years of invented quarters of fictional chains with tickers such as EX1.
It is built with a weak link on purpose: half a percent of return per point
of fill, plus noise. It shows what the page looks like, not how real chains
behave.

## Exports

Rows built on Esri images are left out unless you ask for them, and the
export says how many. If included, each says "Esri Wayback: pilot only, not
for publication" ([wayback-archive.md](./wayback-archive.md)). Every export
carries image sources, capture dates, resolution, detector, threshold and
limitations; one with returns also the price source, and whether the
specification was frozen and the held-out period opened. A backup and a
picture of the price chart do contain prices: do not pass them on if your
provider forbids it.
