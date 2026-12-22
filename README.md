# Groceries Predictor

Repository: [JanisKre/Grocery-lot-occupancy](https://github.com/JanisKre/Grocery-lot-occupancy)

Measures how full the parking lots of US grocery and big-box stores are,
from aerial and satellite imagery, and tests whether that occupancy
predicts the chains' reported sales and share prices.

Status: **set-up and feasibility phase** (December 2026). The desktop app is
the Electron app of
[Dealership Risk Mapping](https://github.com/JanisKre/DealerShipRiskMappingApp)
(commit `e083064`), copied unchanged apart from its name; its hail and
insurance modules are still in place and are removed step by step. The
vehicle detector is the same model (`dealer_vehicles`, YOLO11s-OBB).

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
| `desktop-app/` | Electron app: map, store import, imagery, vehicle detection, image series per site |
| `training/` | Training studio and pipeline of the vehicle detector |
| `datasets/` | Candidate firms, their banners and store locations from OpenStreetMap; sample portfolios for the app |
| `research/SPECIFICATION.md` | Study specification: hypotheses, sample, measurement, outcomes, tests, placebos |
| `research/imagery_density/` | Feasibility measurement: how many dated images the Esri Wayback archive holds per store |
| `research/sentinel1_density/` | Feasibility measurement: how often and at what local time Sentinel-1 passes a store |
| `research/scene_pairs/` | Feasibility measurement: how often a store shares an image with another firm's store |
| `research/sentinel1_pilot/` | Pilot: Sentinel-1 backscatter of Costco parking lots on closing days (check V2), with protocol and tests |
| `research/validation/` | Which archive images fall on closing days and strike days (checks V2 and V4) |
| `research/measurement/` | From counts per store-image to the fill-rate change per firm and fiscal quarter, with tests |
| `research/outcomes/` | Firm records, earnings-announcement times and fiscal quarters from SEC EDGAR |
| `docs/` | Methodology notes inherited from the dealership app (imagery sources, image series, detector benchmark) |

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
| Is another firm's store in the same image? | 75 % of 68,932 stores have one within 1 km, 97 % within 15 km; at 60 sampled stores the nearest one is in the same image for 182 of 185 usable images | [research/scene_pairs/README.md](./research/scene_pairs/README.md) |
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
security baseline (inherited, still describing the dealership app).

## Licence

AGPL-3.0-only, as the app it is derived from (see [LICENSE](./LICENSE)).
The detector weights are AGPL-3.0; their training data includes sources
released for research only (training/README.md, "Licences").
Store data © OpenStreetMap contributors, ODbL 1.0.

Esri's terms for automated counting on World Imagery are not settled
(docs/stock-over-time-papers/research.md). Wayback imagery is used here for
the feasibility measurement (metadata only) and for piloting, not as the
basis of a published result.
