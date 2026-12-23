# Main-process services

Everything that touches the network, the file system, the database or a
native module. The window reaches a service only through an IPC channel
(`src/main/ipc/handlers/`, checked by `src/main/ipc/handle.ts`). Calculations
without side effects live in `src/shared/` (`analysis/`, `image-series.ts`).

| Folder          | What it does                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `reference/`    | Reads the bundled lists: store catalogue, firms, reports, fiscal quarters                                    |
| `watchlists/`   | Watchlists and their stores, the synthetic example, the `.glo` file                                          |
| `io/`           | Store import from CSV and Excel, save dialog, files the user exported                                        |
| `search/`       | Address search (Photon) and geocoding (Nominatim)                                                            |
| `lots/`         | Proposes a lot outline from OpenStreetMap parking areas (Overpass, else vector tiles)                        |
| `imagery/`      | Tiles, capture dates, Esri Wayback versions, the user's own tile source, the detector and its download       |
| `image-series/` | Counts a store's images, stores the vehicles found, derives the count on the lot, reviews ([docs][series])   |
| `jobs/`         | Model, outline, images and counts for many stores in the background, one job at a time                       |
| `prices/`       | Prices from Twelve Data or EODHD, or files; stores each series with source, date and hash                    |
| `outcomes/`     | Imports reported transactions, sales and revenue from a CSV file; withholds held-out quarters                |
| `analysis/`     | Collects the input for `shared/analysis/`, records pairings and held-out openings ([docs][method])           |
| `export/`       | Tables, pictures, the replication package and the report draft, with sources and limits, without Esri counts unless asked |
| `ai/`           | Optional assistant over the open watchlist with read-only lookups, a second look at one image, connection test, local models, log of every request |
| `core/`         | HTTP with allowlist, proxy sign-in, settings and keys, policy file, cache, backup, log, diagnostics, updates |

Rules that hold across the folders:

- Requests go through `core/http.service.ts` (time limits, retries, host
  allowlist). The user's own tile source goes through
  `imagery/custom-tile-fetch.ts`, which also checks the resolved address.
- Errors the window shows carry a code from `src/shared/errors.ts`; the text
  is translated there.
- Every count keeps its image, capture date, resolution, detector and
  threshold. A count is never estimated.
- The held-out returns leave `analysis/` only after they were opened, and
  the opening stays on record.

Tests sit next to the file. `profile.test-setup.ts` gives them a throw-away
profile with real databases and invented stores, images and counts.

[series]: ../../../../docs/image-series.md
[method]: ../../../../docs/share-price.md
