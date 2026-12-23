# Grocery Lot Occupancy

How full are the parking lots of US grocery and big-box stores, and does
that say anything about the share price?

Grocery Lot Occupancy is a desktop app and a study around that question.
The app counts vehicles on store parking lots in dated aerial and satellite
images, turns the counts into a fill rate, compares each store with itself a
year earlier, and sets the result per chain and fiscal quarter against the
share price around the earnings report. The study in `research/` tests the
same link with a specification fixed in advance.

**[Website with live demos](https://janiskre.github.io/Grocery-lot-occupancy/)**

It is a local, single-user app: no account and no server, and your data
stay on your computer. It describes data and gives no investment advice.

## What the app does

- **Result.** One question per chain: are its parking lots fuller than a year
  ago, and does its share then rise when it reports the quarter? The page
  gives the answer first, in a plain sentence, then the newest quarter and a
  chart. Statistics, every quarter and the sources are one click away.
- **Stores.** Pick stores from 93,461 US locations of 38 listed chains, a
  file or an address. A click on a store shows every dated image of it. The
  outline of each parking lot comes from OpenStreetMap and can be redrawn.
- **One button.** "Count cars" finds the lots, loads every archived
  image and counts the vehicles, store by store; it can be stopped and
  resumed at any time.
- **Checks.** Each result comes with cross-checks: the fill adjusted for the
  day or set against neighbours in the same image, placebos, closing days,
  and the smallest link the data could show. Sales figures you import are
  compared link by link, from store traffic to the share price.
- **Passing it on.** A replication package holds the counts behind every
  figure, the app's result and a manifest with checksums;
  `research/measurement/fill.py` computes the result again from it. A report
  draft states data, measurement, results and limits without an AI model.
  Both can be written without a window
  ([docs/command-line.md](docs/command-line.md)).
- **Optional AI model.** With a model you configure, the assistant answers
  questions about the open watchlist and looks up single chains and
  quarters, gives a second opinion on one image, and proposes figures from a
  press release you paste in. It changes no count and no figure.
- **Image sources.** The Esri archive (pilot only), public-domain NAIP
  aerial images from the USGS, and dated images of your own.
- **Example.** Synthetic data of fictional chains, so that every
  page can be tried without images, a detector or prices.

What it does not do:

- **It ships no share prices.** The app loads them from a provider with your
  own free key, or from a CSV file.
- **It is not a trading signal.** Archived images appear a median of about
  a year after they were taken, and there are few of them: about 0.3 usable
  images per store and year. For many chains the honest answer is "too few
  images", and the app says so instead of showing a number.
- **The vehicle detector is not validated on US satellite images.** It was
  trained on aerial images of vehicle lots in Germany at 0.1 m per pixel.

Status: December 2026, before the first release.

## Research question

Does the year-over-year change in parking-lot fill rate of a chain's stores
predict

1. the growth of its comparable transactions (store traffic),
2. its comparable-store sales growth,
3. its revenue surprise, and
4. the abnormal return around the quarterly report?

Each link is tested on its own. Prior evidence: Katona, Painter, Patatoukas
and Zeng, *On the Capital Market Consequences of Big Data: Evidence from
Outer Space*, JFQA 60(2), 2025 (44 US retailers, 2011–2017, purchased
imagery). This project replicates the idea after 2017 with an open,
documented measurement. The primary sample is every listed US store-based
retailer that meets a fixed rule (38 candidates); the grocery chains are a
named subsample.

Hypotheses, sample, variables and tests are fixed in
[research/SPECIFICATION.md](./research/SPECIFICATION.md) before any outcome
data are loaded (draft, not yet frozen).

## Repository

| Folder | What it is |
| --- | --- |
| `desktop-app/` | The app (Electron): stores, lot outlines, imagery, vehicle detection, occupancy, share prices |
| `desktop-app/src/site/` | The project website with its live demos |
| `training/` | Training studio and pipeline of the vehicle detector |
| `datasets/` | Candidate firms, their banners and store locations from OpenStreetMap and All The Places; sample store lists for the app |
| `research/SPECIFICATION.md` | Study specification: hypotheses, sample, measurement, outcomes, tests, placebos |
| `research/imagery_density/` | Feasibility measurement: how many dated images the Esri Wayback archive holds per store |
| `research/sentinel1_density/` | Feasibility measurement: how often and at what local time Sentinel-1 passes a store |
| `research/scene_pairs/` | Feasibility measurement: how often a store shares an image with another firm's store |
| `research/sentinel1_pilot/` | Pilot: Sentinel-1 backscatter of Costco parking lots on closing days (check V2), with protocol and tests |
| `research/validation/` | Which archive images fall on closing days and strike days (checks V2 and V4) |
| `research/measurement/` | From counts per store-image to the fill-rate change per firm and fiscal quarter, with tests |
| `research/outcomes/` | Firm records, earnings-announcement times and fiscal quarters from SEC EDGAR; format and checks for the sales figures, none loaded |
| `research/analysis/` | The study's tests, placebos and power calculation, checked on simulated data |
| `research/sentinel1_index/` | Draft protocol and code for a quarterly radar index per chain, with its noise |
| `research/weather/`, `research/events/` | Weather per store and capture day; known closures and storms to calibrate the measurement |
| `docs/` | How the app measures: imagery sources, image series, lots and share prices, detector benchmark, UI rules |

## Feasibility measurement

`research/imagery_density/` measures, for a fixed random sample of 300
stores, how many distinct dated images Esri World Imagery Wayback holds,
at which resolution and on which dates. Results and the decision they
support: [research/imagery_density/README.md](./research/imagery_density/README.md).

```bash
cd research/imagery_density
python3 fetch_stores.py      # store list from OpenStreetMap
python3 measure_density.py   # Wayback metadata per store (cached)
python3 analyze_density.py   # tables and data/summary.json
```

Four further measurements of 22 December 2026. The first three read
catalogues and metadata only; the last reads radar pixels of parking lots
on closing days. No aerial or satellite photograph was downloaded and no
vehicle counted:

| Question | Result | Write-up |
| --- | --- | --- |
| Does Sentinel-1 radar pass often enough? | A median of 7 passes per store and quarter in one viewing geometry, against 0.3 usable Wayback images per year. Every pass is at about 06:00 or 18:00 local solar time; whether backscatter tracks fill is untested | [research/sentinel1_density/README.md](./research/sentinel1_density/README.md) |
| Is another firm's store in the same image? | 75 % of the 68,932 OpenStreetMap stores have one within 1 km, 97 % within 15 km; at 60 sampled stores the nearest one is in the same image for 182 of 185 usable images | [research/scene_pairs/README.md](./research/scene_pairs/README.md) |
| Does the radar see a closed store? | Yes: at 60 Costco stores the lot's backscatter is 1.3 dB lower on weekday closing days than on neighbouring open weekdays (95 % interval 1.0 to 1.6 dB); roofs and other days show nothing. The whole closed-to-open difference is 1.2 times the noise of one pass | [research/sentinel1_pilot/README.md](./research/sentinel1_pilot/README.md) |
| Do images exist on closing days and during the King Soopers strikes? | Wayback: a few for Costco, none for the strikes. Sentinel-1: for every chain and for the strike of February 2025, not for January 2022 | [research/validation/README.md](./research/validation/README.md) |

## Development

Requires Node.js 22 or newer. Run from `desktop-app/`:

```bash
npm ci
npm run rebuild
npm run dev
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the process model and the
security baseline.

## Licence

AGPL-3.0-only (see [LICENSE](./LICENSE)).
The detector weights are AGPL-3.0; their training data includes sources
released for research only (training/README.md, "Licences").
Store data © OpenStreetMap contributors, ODbL 1.0; stores missing there from
[All The Places](https://www.alltheplaces.xyz/), CC0.

Esri's terms for automated counting on World Imagery are not settled
(docs/wayback-archive.md). Wayback imagery is used here for
the feasibility measurement (metadata only) and for piloting, not as the
basis of a published result.
