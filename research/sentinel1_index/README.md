# Sentinel-1 index: change in lot backscatter per chain and quarter

Built on 23 December 2026. **Status: method and code, no result.** No radar
pixel of this panel has been read, and the test against a known change has
not been run. Rules: [PROTOCOL.md](./PROTOCOL.md), written before any pixel.

The closing-day pilot (`../sentinel1_pilot/`) showed that the radar tells a
closed Costco from an open one. This folder turns passes into ΔS1, the
change of a chain's lots on a year earlier in dB. It is a measurement of its
own and is never mixed with vehicle counts or ΔFill.

## Is it precise enough? On the pilot's data: not for a single quarter

`noise.py` splits the noise of the pilot's open weekday evenings into parts
that average out and parts that do not (`data/noise.json`). The
closed-to-open difference of 1.33 dB (lot less roof) is taken as 100 %.

Smallest change a chain-quarter could show (80 % power, two-sided 5 %), with
7 passes on each side and nothing shared by all stores (best case):

| Signal, sample | 200 stores | 600 stores | 1,000 stores |
| --- | --- | --- | --- |
| Lot less roof, any two years (126 comparisons, 52 stores) | 42 % | 29 % | 25 % |
| Lot less roof, one year apart (66 comparisons, 30 stores) | 35 % | 34 % | 33 % |
| Lot alone, any two years | 33 % | 22 % | 20 % |
| Lot alone, one year apart | 27 % | 25 % | 24 % |

- **Chains' traffic moves by a few percent a year [K].** One quarter of one
  chain therefore says nothing, however many stores are read: passes on the
  same day share their noise, and more stores do not remove that.
- **Over many chain-quarters it is weak at best.** If traffic differs
  between chains by 2 to 4 percentage points (assumed, not measured), 3 to
  13 % of the variance of ΔS1 at 600 stores would be signal. A true
  correlation with traffic-driven outcomes would shrink to 0.2 to 0.4 of its
  size.
- **The worst case is far worse.** The part shared by all stores for weeks
  is estimated at zero for lot less roof, but its interval reaches values at
  which 58 to 127 % would be needed at 600 stores. The pilot is too small to
  settle this.
- **Subtracting the roof adds noise to single passes** (1.3 to 1.5 dB
  against 0.9 dB for the lot alone). It stays the primary signal of the
  draft because it removes weather and sensor changes; whether that is
  worth it can be decided before the panel is read, not after.

This is arithmetic on data read for another purpose: Costco only, weekdays
around holidays, few comparisons one year apart, the same stores in several
comparisons, and a response assumed to be linear in dB. Real changes in
Costco's customers count as noise in it. When the two samples were chosen,
the pilot's pixels were known: the first version, consecutive years around
one holiday, had a single comparison.

**Consequence**: read the strike panel first. A bulk run for all chains is
not justified by these numbers.

## Run

```bash
python3 noise.py                               # a second, committed data only
python3 plan.py strike                         # outlines and catalogue, no pixel
python3 read_passes.py strike                  # says what it would transfer
python3 read_passes.py strike --start          # transfers; resumable
python3 strike.py                              # the test, data/strike_result.json
python3 plan.py panel --tickers COST,WMT,KR --stores 200
python3 read_passes.py panel --start
python3 index.py                               # ΔS1; --signal roof is the placebo
python3 -m unittest discover -s tests
```

`plan.py ... --morning` and the runs `strike_morning` and `panel_morning`
give the morning placebo. Reading is VV only. Cost estimates come from the
pilot: about 0.5 MB and 0.08 seconds per store and pass; a store has roughly
300 evening passes from 2016 to 2026, so 600 stores would be some 90 GB and
four hours.

| File | Content |
| --- | --- |
| `panel.py` | Stores, neighbour rule, orbits, holidays; loads the pilot's modules with their caches moved here |
| `plan.py`, `read_passes.py` | What to read; reading it |
| `index.py` | Passes → store-quarter → ΔS1 with a standard error clustered by store and date |
| `strike.py` | The King Soopers test with its draft bars |
| `noise.py`, `data/noise.json` | The noise arithmetic above |

## Not known

- Whether ΔS1 follows customers at all: that is the strike test.
- Which King Soopers stores were on strike and when it ended. Put the list
  in `data/strike_stores.csv` (column `store`, such as `way/123`).
- How many stores keep a lot of their own. The 300 m rule leaves 65 of 117
  King Soopers stores and 78 stores of other trades near them, before the
  lot-size rule; of all mapped stores it leaves 383 of 642 Costco, 3,281
  of 5,208 Walmart and 1,388 of 2,581 Kroger.
- Whether the strike test reaches its 30 controls. The plan was stopped at
  40 of 143 outlines because the OpenStreetMap servers answered slowly; run
  `plan.py strike` again to go on. Of those 40 King Soopers stores 29 have a
  large enough lot, with about 243 passes each (3.4 GB together). Their
  passes in the strike window fall on two days, 7 and 14 February 2025: the
  estimate rests on two evenings.
- Rain and snow on the lot: no weather data are used.

## Sources and licences

Sentinel-1 RTC, Microsoft Planetary Computer, CC BY 4.0; contains modified
Copernicus Sentinel data. Outlines and stores © OpenStreetMap contributors,
ODbL 1.0.
