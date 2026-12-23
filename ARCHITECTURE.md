# Architecture

Grocery Lot Occupancy is a local, single-user Electron app. What it does is
in the [README](./README.md), how its figures are made in
[docs/share-price.md](./docs/share-price.md).

## Stack

| Area | Choice |
| --- | --- |
| Shell, build | Electron 45, electron-vite 6 with Vite 8, electron-builder |
| Language | TypeScript 6 (strict), separate configurations for main and window |
| Window | React 19, shadcn/ui on Radix, Tailwind CSS 4, Zustand 5, Recharts, Leaflet with Geoman |
| Data | better-sqlite3, two files in the user's data folder |
| Detector | onnxruntime-node (YOLO11s, oriented boxes) in a utility process |
| Boundary checks | Zod on every IPC message |
| Languages | i18next, English, German, French |
| Tests | Vitest, Playwright with axe-core |

## Three processes

```
Window (sandboxed, no Node)
  pages: Link, Stores, Settings
        │  window.api, typed (src/preload)
        ▼
Main process
  ipc/       checks sender and payload, calls one service
  services/  network, files, database, detector (map: src/main/services/README.md)
  db/        lot-occupancy.db and lot-occupancy-cache.db
        │
        ▼
Utility processes: detector (ONNX), Excel import
```

`src/shared/` is used by both sides: channel names, Zod schemas, types, and
the whole calculation from counts to figures (`src/shared/analysis/`). That
part has no side effects: it gets stores, counted images, quarters, reports
and prices, and returns what the pages show. The main process loads the data,
runs it and sends the result; the window only draws.

Consequences worth knowing:

- **The held-out returns never reach the window** unless the period was
  opened. They are masked inside the calculation in the main process.
- **The study record cannot be edited.** The table of openings and first
  pairings has database triggers against changes and deletions, and restoring
  a backup merges it. Only "Delete all data" removes it.
- **The example watchlist runs through the same calculation** as real stores,
  with invented input. It needs neither network nor detector.

## From store to figure

1. `reference/` reads the bundled lists: 93,461 stores, 38 firms, fiscal
   quarters, times of the earnings reports.
2. `lots/` proposes a lot outline from OpenStreetMap: from an Overpass server
   or, if none answers within ten seconds, from the vector tiles of the
   OpenStreetMap Foundation. Where no parking area is mapped, it estimates an
   area around the building, which shows vehicles but enters no figure.
3. `image-series/` finds every archived image of the lot, has `imagery/`
   capture and count it, and stores the boxes per image. Counts at another
   threshold or in another outline are derived from the stored boxes.
4. `jobs/` does steps 2 and 3 for many stores in the background, after
   fetching the detection model if it is missing. A store that fails does not
   stop it, and neither does a silent map: such stores are counted in an
   estimated area and caught up by the next job. It can be stopped and started again, which passes over finished
   stores, and it survives a reload of the window.
5. `prices/` imports price files or asks the provider.
   `outcomes/` imports reported sales figures from a CSV file.
6. `analysis/` puts it together with `shared/analysis/`.
7. `export/` writes tables and pictures with sources and limits.

Store lists come in as CSV, TSV or Excel files and tables go out as CSV or
Excel. `io/` reads and writes both itself: `xlsx-read.ts` and
`xlsx-write.ts` on top of `zip.ts` and `xml-tokens.ts`, with no spreadsheet
library. A workbook is read in its own process (`workers/xlsx-import.worker.ts`).

## Data

`lot-occupancy.db`: watchlists, one row per store, image series, scenes with
packed boxes, image reviews, price series, sales figures, chosen reports, study record,
conversations, AI log, settings. Keys are encrypted by the system's key store.

`lot-occupancy-cache.db`: tiles and service answers with an expiry. It can be
deleted at any time.

A watchlist is exported as a `.glo` file (JSON) with its stores and outlines,
without images, counts, prices and keys.

## Security

- `contextIsolation` and `sandbox` on, `nodeIntegration` off; the window is
  served from its own `app://` scheme with a strict content policy.
- Every channel has a constant, Zod schemas for request and answer, a handler
  that checks the sender, and a typed preload method.
- Requests leave only through one function with a list of allowed servers
  (`src/shared/egress-hosts.ts`).
- Electron fuses, update checks and the threat notes are in
  [SECURITY.md](./SECURITY.md).

## Outside the app

`research/` holds the study in Python: specification, feasibility
measurements and the same aggregation as the app, tested against a common
case. `training/` trains the detector; its page (`desktop-app/src/studio/`)
reuses the app's components but is not part of the app. So does the project
website ([desktop-app/src/site/](desktop-app/src/site/README.md)): its live
demos run the app's interface and analysis in the browser, on the synthetic
example.
