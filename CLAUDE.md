# Coding agent instructions

## Project scope

Groceries Predictor measures parking-lot occupancy at US grocery stores from
aerial and satellite imagery and tests whether it predicts the chains' sales
and share prices (README.md, "Research question").

The desktop app is a copy of the Dealership Risk Mapping app
(`/Users/janis/GitHub/DealerShipRiskMappingApp`, commit `e083064`). Its hail,
NatCat, insurance and German-geodata modules (`services/hail/`,
`services/analysis/risk/`, `services/geodata/`, `services/parcels/`, the
state orthophoto registry) are still present and are being removed; do not
extend them. The imagery, detection and image-series code
(`services/imagery/`, `shared/stock-series.ts`) is the core to build on.

It stays a local, single-user Electron application. The renderer is
untrusted web content, the preload is a narrow typed bridge, and the main
process owns filesystem, network, database, and native-module access. Read
the relevant skill in `.claude/skills/` before changing a governed area.
Renderer UI follows one shadcn/ui system: read `docs/ui-system.md` (skill
`ui-system`) before adding or changing pages, dialogs, panels or texts.

`research/` holds the analyses outside the app (Python, standard library
where possible). The app is the measuring instrument; econometrics and
market data live in `research/`, versioned and reproducible.

## Non-negotiable boundaries

- Keep `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`.
- Every IPC channel needs a constant, a Zod request/response schema, a main
  handler, and a typed preload method. Validate the sender and payload in the
  main process; never use unchecked casts at the IPC boundary.
- Never commit API keys, ONNX model binaries, imagery tiles, HTTP caches, or
  generated build output. The exception is `datasets/`: public store
  locations from OpenStreetMap (ODbL 1.0, see `datasets/README.md`).
- Keep external URLs and Electron navigation allowlisted and validate custom
  provider URLs before fetching.
- Keep provenance with every count: image source, capture date, resolution,
  detector version, threshold, limitations.
- Esri World Imagery (Wayback) is for feasibility work and piloting only
  until its terms for automated counting are settled. Do not publish counts
  derived from it.

## Research standards

- Fix the specification before looking at returns: hypotheses, sample,
  variables, tests. Changes after that are reported as exploratory. The
  specification is `research/SPECIFICATION.md`; once frozen, change it
  only through its amendments table.
- Keep a held-out period; report placebo tests and standard errors clustered
  by firm and quarter.
- A null result is a valid result. Never tune the measurement on the
  outcome (returns, sales).
- Scripts in `research/` are deterministic: fixed seeds, cached inputs, and
  the date of every external download recorded.

## Development workflow

Run from `desktop-app/`:

```bash
npm ci
npm run rebuild
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:coverage
npm run build
npm run test:e2e
```

Native dependencies (`better-sqlite3`, `onnxruntime-node`, and `sharp`) must be
rebuilt after dependency or Electron changes. Update the lockfile together
with `package.json` and run `npm audit` for dependency changes.

## Changes

- Keep changes focused and update tests and documentation together.
- Remote: `https://github.com/JanisKre/Grocery-lot-occupancy` (public).
  Push fast-forward commits only; ask the owner before force-pushing,
  creating tags or releases, or changing repository settings.
