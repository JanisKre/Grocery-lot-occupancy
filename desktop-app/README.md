# Grocery Lot Occupancy: desktop app

A local, single-user Electron app. It finds the parking lots of US grocery
stores, counts cars on aerial and satellite images of them, turns the counts
into a fill per chain and fiscal quarter, and sets that fill against the
chain's share price around its quarterly reports. What the figures mean and
what they cannot show is in [docs/share-price.md](../docs/share-price.md).

The app ships with the store catalogue, the study's firms, their reports and
fiscal quarters (from `datasets/` and `research/`). It ships **no prices**:
import a CSV file, or enter a key for EODHD in the settings. The example
watchlist is synthetic and works without network, model and prices.

## Development

```bash
npm ci
npm run rebuild   # native modules (better-sqlite3, onnxruntime-node, sharp) for Electron
npm run dev
```

| Script                         | Purpose                                                      |
| ------------------------------ | ------------------------------------------------------------ |
| `npm run build`                | Production build into `out/`, third-party notices            |
| `npm run typecheck`            | TypeScript, main and renderer                                |
| `npm run lint`                 | ESLint without warnings                                      |
| `npm run format:check`         | Prettier                                                     |
| `npm test`, `test:coverage`    | Unit tests (Vitest)                                          |
| `npm run smoke`                | Starts the built app on a throw-away profile                 |
| `npm run test:e2e`             | Playwright tests on the build                                |
| `npm run benchmark:detection`  | Measures a detector through the app's own inference          |
| `npm run pack`, `npm run dist` | Unpacked app, installers for the current system (`release/`) |

`npm run test:e2e` runs without a visible window; `GLO_E2E_SHOW=1` shows it.
`GLO_E2E_USER_DATA` puts the profile elsewhere.

## Vehicle detector

`lot_vehicles.onnx` (YOLO11s-OBB, about 39 MB, AGPL-3.0) is not in the
repository. `src/shared/model-release.json` holds its fixed address on Hugging
Face, its SHA-256 and its manifest.

- The app offers to download it into the profile's `models/` folder.
- `npm run fetch:model` puts it into `resources/models/` for installers.
- A model of your own (`training/export.py --install`) goes into the
  profile's `models/` folder and takes precedence.

Without a detector the app does not count; it never estimates a count.
Measurements: [docs/detection-benchmark.md](../docs/detection-benchmark.md).

## Structure

- `src/main/`: IPC handlers, services, SQLite, ONNX inference in a utility
  process ([services](src/main/services/README.md))
- `src/preload/`: the typed `window.api`, the only way from the window to
  the main process
- `src/renderer/`: React, shadcn/ui, Leaflet, Zustand
  ([docs/ui-system.md](../docs/ui-system.md))
- `src/shared/`: IPC channels, Zod schemas, types and the analysis itself
- `src/studio/`: the training studio's page (`training/`)
- `src/site/`: the project website and its live demos
  ([README](src/site/README.md))

`contextIsolation` and `sandbox` are on, `nodeIntegration` is off. Requests go
only to the hosts in `src/shared/egress-hosts.ts` and those the user or a
policy file configured.

User data: `lot-occupancy.db` (watchlists, images, counts, prices, the
study's record) and `lot-occupancy-cache.db` (tiles and answers, can be
deleted at any time).

## Counts and publication

Esri World Imagery (Wayback) is for piloting only. Exports leave out counts
from it unless you ask for them, and then mark them.
