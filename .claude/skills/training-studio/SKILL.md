---
name: training-studio
description: Start the vehicle-detector training studio (labeling, training rounds, model install) and get a fresh clone ready for fine-tuning. Use when someone says "start the training studio", "starte das Trainingsstudio", "lance le studio d'entraînement", or wants to label tiles or fine-tune the detector.
---

# Training studio

The studio is a local web page served by `training/studio.py` on
`http://127.0.0.1:8770`. Its UI is built from `desktop-app/src/studio` into
`training/studio-dist/`. It runs on macOS (Apple silicon, MPS); training on
other systems needs `--device cpu` and is slow.

## Start it

1. Run `training/start_studio.sh --check` and tell the user what is missing
   (venv, Python packages, `node_modules`, the UI build, data).
2. Run `training/start_studio.sh --no-browser` **in the background**. It creates
   `training/.venv` (Python 3.11/3.12), installs `requirements.txt`, runs
   `npm ci` and `npm run build:studio` when needed, and then starts the
   server. The first run downloads PyTorch and takes several minutes.
3. Wait for the line `training studio at http://127.0.0.1:8770/?k=…`, then
   open exactly that URL for the user, key included (built-in browser or
   `open "<url>"`). The key changes with every start; without it the studio
   answers 403, so that no other program on the computer can read the page.
   If the port is taken, pass `--port 8771`.
4. The language switch (Deutsch / English / Français) is in the studio's
   navbar; the choice is remembered in the browser.

Stopping the server (Ctrl+C or killing the process) does not stop a
running training job; jobs run detached and log to `data/studio/`.

## No data yet (fresh clone)

Imagery and labels are never committed, so a clone starts with an empty
`training/data/`. Get to the first labels:

1. The studio's **Übersicht** shows the setup steps one at a time
   ("Einrichten"): **Standortliste anlegen** (`select_sites.py`, picks stores
   from `datasets/data/retail_stores_us_all.csv`; no file needed),
   **Kacheln laden** (`fetch_tiles.py`, public-domain aerial images from the
   USGS, about 25 s per site), **Startgewichte laden** (`yolo11s-obb.pt`,
   about 20 MB from Ultralytics' GitHub; ask first) and **Erste Vorschläge
   berechnen** (`autolabel.py --dota`, fills the Labeln queue). The
   command-line equivalents are in training/README.md, "Quick start".
2. The USGS images are sharp enough (0.3 m) in 16 states only. For stores
   elsewhere the user needs an own source in `data/tile_source.toml`
   (training/README.md, "Imagery"); never put Esri World Imagery there.
3. Label in the **Labeln** tab, finish whole sites, then build the dataset
   and start the first full training in the **Training** tab (at least 5
   finished sites). Later rounds use "Speichern & neu trainieren".

## Rules

- Never commit anything under `training/data`, `runs`, `export`, weights or
  `studio-dist` (all git-ignored).
- `Installieren` replaces the app's model in
  `~/Library/Application Support/Grocery Lot Occupancy/models` (with a
  backup). Confirm with the user before installing.
- To try the studio without touching real labels, start it with
  `TRAINING_DATA_DIR=<copy of data>` and `TRAINING_APP_MODELS_DIR=<scratch dir>`.
  runs/, export/ and dataset.yaml then live in the data copy too; shipping a
  release and reading the real app database are refused in that mode.
- A training round takes from about 25 minutes to over an hour on a MacBook
  Air M4, depending on the number of tiles; tell the user before starting one.
- UI texts live in `desktop-app/src/studio/locales/{de,en,fr}.json`; add a key
  to all three when changing the UI, then rebuild with `npm run build:studio`.
  A new refusal code, stage or job title in `studio.py` (`MESSAGES`, `STAGES`,
  `TITLES`) needs its key under `server.`, `jobs.stage.` or `jobs.title.`;
  `src/studio/locales/locales.test.ts` fails otherwise.
