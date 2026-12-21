# Groceries Predictor

Repository: [JanisKre/Grocery-lot-occupancy](https://github.com/JanisKre/Grocery-lot-occupancy)

Measures how full the parking lots of US grocery stores are, from aerial and
satellite imagery, and tests whether that occupancy predicts the chains'
reported sales and share prices.

Status: **set-up and feasibility phase** (December 2026). The desktop app is
the Electron app of
[Dealership Risk Mapping](https://github.com/JanisKre/DealerShipRiskMappingApp)
(commit `e083064`), copied unchanged apart from its name; its hail and
insurance modules are still in place and are removed step by step. The
vehicle detector is the same model (`dealer_vehicles`, YOLO11s-OBB).

## Research question

Does the year-over-year change in parking-lot fill rate of a chain's stores
predict

1. its comparable-store sales growth,
2. the surprise against analyst expectations, and
3. the abnormal return around the quarterly report?

Each link is tested on its own. Prior evidence: Katona, Painter, Patatoukas
and Zeng, *On the Capital Market Consequences of Big Data: Evidence from
Outer Space*, JFQA 60(2), 2025 (44 US retailers, 2011–2017, purchased
imagery). This project replicates the idea for grocery chains after 2017
with an open, documented measurement.

## Repository

| Folder | What it is |
| --- | --- |
| `desktop-app/` | Electron app: map, store import, imagery, vehicle detection, image series per site |
| `training/` | Training studio and pipeline of the vehicle detector |
| `datasets/` | Store locations of Walmart, Kroger and Costco from OpenStreetMap, sample portfolios |
| `research/imagery_density/` | Feasibility measurement: how many dated images the Esri Wayback archive holds per store |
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
