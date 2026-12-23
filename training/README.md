# Vehicle detector training

This folder trains the detector that counts vehicles on store parking lots: an
oriented-box YOLO11s, started from public DOTA weights and fine-tuned on aerial tiles
at 0.10 m per pixel. It runs locally on an Apple silicon Mac with 16 GB.

Nothing produced here is committed: `data/`, `runs/`, `export/`, `studio-dist/` and
all weights are git-ignored.

## Quick start

```bash
training/start_studio.sh            # sets up what is missing, then opens the studio
training/start_studio.sh --check    # only lists what is missing
```

The script creates `.venv` (Python 3.11 or 3.12), installs the Python packages (on
Apple silicon with Python 3.12 the exact versions of `requirements.lock.txt`, elsewhere
the ranges of `requirements.txt`), builds the studio page and starts `studio.py`. It
prints the address to open, `http://127.0.0.1:8770/?k=…`: the key changes with every
start, and without it the studio answers nothing, so no other program on the computer
can read the page or the tiles. The overview then
offers the first steps one at a time. The same steps on the command line, from this
folder with `.venv` active:

```bash
python select_sites.py --count 80                       # stores → data/sites.csv
python fetch_tiles.py data/sites.csv                    # images → data/raw/, about 25 s per site
python autolabel.py --weights yolo11s-obb.pt --dota     # first suggestions; download the weights in the studio
```

Then label in the studio, finish at least 5 whole sites (40 or more are better), build
the dataset and start the first full training in the Training tab.

**Sandbox.** With `TRAINING_DATA_DIR=<folder>` everything the scripts write stays in
that folder, `runs/`, `export/` and `dataset.yaml` included.
`TRAINING_APP_MODELS_DIR=<folder>` does the same for the app's model folder. The studio
shows a "Sandbox" badge and refuses what would reach outside. Start weights are looked up
there first, then in `training/`.

## Sites

`select_sites.py` picks stores from
[`datasets/data/retail_stores_us_all.csv`](../datasets/README.md) (OpenStreetMap,
ODbL 1.0) or from a CSV with the same columns. It spreads them over states and chains,
keeps 400 m between them (closer sites would leak between training and validation) and
takes only stores in states with sharp enough images. A store without a state in
OpenStreetMap is left out: 22,116 of the 68,932 in the list.

`--extend` appends sites and never changes the existing ones; `--test-share 0.5` holds
half of the new ones out as test sites (`data/test_sites.txt`):

```bash
python select_sites.py --extend --count 120 --test-share 0.5
```

A site is named `<state>-osm<n|w|r><id>` after its OpenStreetMap object, for example
`OH-osmw132910065`. Its tiles cover 160 m around the store, 80 m for drug and variety
stores: 25 or 9 tiles of 64 m.

## Imagery

**The default source covers 16 states, not the whole country.** It is the USGS service
[USGSNAIPPlus](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer)
(The National Map): public domain, credit "USGS, USDA, The National Map:
Orthoimagery" ([terms](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map)).
Its catalogue, read on 2026-12-22, holds NAIP images only for the 48 contiguous states,
one vintage per state:

| Resolution | States |
|---|---|
| 0.3 m | AR, AZ, CT, DE, FL, IA, KS, LA, MA, MD, NH, NJ, OH, OR, RI, VT (2022 or 2023) |
| 0.6 m, WA 1 m | all others, among them CA, TX, NY, IL and GA |

Counting needs 0.35 m or better. Of the stores in the list that have a state, 12,315 of
46,816 (26 %) are in the 0.3 m states. Six test sites in CT, AZ, FL, OH, MA and OR all
came at 0.3 m, captured between 2022-07-11 and 2023-08-23, and single cars were clearly
separable in the two checked by eye. A site in Texas was refused at 0.6 m. So a model
trained on this source has seen no store in the largest grocery markets.
`python fetch_tiles.py --coverage` prints today's table.

`fetch_tiles.py` uses one image per site, never a mix of flights, and refuses coarser
ones (`--max-gsd`). For every tile it writes source, image name, native resolution,
capture date, licence and attribution to `data/tile_meta.csv`. Dataset, passport,
evaluation and model card read them from there.

**Your own source for other states.** Many states and counties publish sharper images.
Describe one service in `data/tile_source.toml`; it is used first in the states it names:

```toml
name = "Example County Orthoimagery 2024"
kind = "wms"                       # wms (needs layer), arcgis (ImageServer) or xyz (needs zoom)
url = "https://example.org/wms"    # https only
layer = "rgb"
native_gsd_m = 0.15
captured = "2024-03"
licence = "CC BY 4.0"
licence_url = "https://creativecommons.org/licenses/by/4.0/"
attribution = "Example County GIS"
publishable = true                 # may a model trained on it be published?
states = ["NC"]
```

You state resolution, date and licence yourself, so check them with the provider. Esri
World Imagery is not used for training: its terms for automated counting are not
settled.

## Studio

Four tabs, in German, English or French:

- **Overview**: where every step stands and what to do next.
- **Label**: confirm suggestions, draw missing vehicles, finish tiles. The Audit tab
  asks about vehicles missing from finished sites.
- **Training**: rounds, learning curves, dataset, full training from the start weights.
- **Models**: count error per threshold, export, install (with a backup), release pin.

**Labeling rules.** One box per vehicle, tight around the body, whatever its type.
Include vehicles that are partly hidden or cut by the tile edge; leave out those under
roofs, carports or trees. A tile without vehicles is valid. "Tile done" counts
unanswered suggestions as "no", but leaves existing labels as they are. Only sites with
every tile done go into training.

**Which site next.** "Hardest first" in the Label tab orders the open sites
by how unsure the current model is (the mean over a site's tiles of
4·s·(1−s) summed over its suggestions, s being the score), so a label goes
where the model learns most. Validation and test sites keep their place:
picking them by difficulty would bias the measured error.

**Rounds.** "Save & retrain" builds the dataset, fine-tunes the last model for 15
epochs, measures it on the validation sites, exports it and computes new suggestions for
the open tiles. You can keep labeling meanwhile. Nothing is installed automatically.

The server binds to 127.0.0.1, refuses other hosts and origins and wants a per-start
token for every write. Two steps go online: loading tiles and downloading start weights.
Jobs run detached and log to `data/studio/`, so closing the page does not stop them.
After changes to the page run `npm run build:studio` in `desktop-app/`.

## Suggestions and review

`autolabel.py` predicts every tile eight times (four rotations, mirrored) and sorts the
merged boxes into `sure` (accepted, still shown), `check` and `candidate` (questions).
On 11 validation sites of vehicle lots in Germany (0.1 to 0.2 m per pixel), 92 % of the
labeled vehicles were `sure` and 3.5 % were not found. On store parking lots this has
not been measured yet: `python autolabel.py --eval && python measure_autolabel.py`.

- **Audit**: `autolabel.py --audit` looks for missing and doubtful labels in finished
  sites. Audit validation sites first; every score is measured against them.
- **Second proposer**: `--second yolo26x-obb.pt --second-dota` runs an independent
  model. What only one of the two sees becomes a question; on test sites always.
- **Claude**: `claude_review.py sheets` renders questions as numbered crops,
  `apply --auto` accepts only its "no" on weak candidates.
- **Other vision models**: `vlm_review.py` with the reviewers in `reviewers.toml`. One
  may decide only a kind of "no" it has shown to be reliable on your labels, and never
  on validation or test sites. Hosted reviewers need `--allow-remote`, because the
  crops leave this machine; keys come from environment variables.

**Miscounted stores from the app.** `harvest_app.py` reads the app's database
(read-only) and adds the locations of stores with an image left out as "miscounted" to
`data/sites.csv`. They go into training only: the model is known to fail there, so in
validation they would bias the score. A model trained on a store that is not in
OpenStreetMap cannot be published.

## Dataset and evaluation

`make_dataset.py` splits by site, never by tile. Validation sites stay fixed
(`data/val_sites.txt`) so that rounds remain comparable; `--resplit` and `--grow-val`
change that on purpose. `--pseudo` adds unfinished sites with their `sure` boxes to
training. Tiles of 0.15 m or better also get degraded copies (`--degrade`), because the
app counts on softer images.

Checkpoints and thresholds are chosen on validation. Test is scored once at the end; a
ledger in the label history records every look.

```bash
python evaluate.py --sweep                 # validation: count MAE, bias, within 10 %, precision, recall
python evaluate.py --split test --sweep    # at the end only
python compare_models.py                   # your runs against public models
python analyze_errors.py --sheets          # where the model fails
```

The app filters and merges boxes in its own way, so take the final threshold from the
app benchmark (the studio runs it for every round), then install the model:

```bash
cd ../desktop-app
DETECTION_SWEEP_MODEL=../training/export/lot_vehicles.onnx \
DETECTION_SWEEP_JSON=../training/data/studio/evals/app-lot-obb.json npm run benchmark:detection
cd ../training
python export.py --install --default-conf 0.45
```

The app loads `lot_vehicles.onnx` and `lot_vehicles.json` from its `models` folder after
a restart, in place of the model it ships with. The manifest
(`desktop-app/src/shared/model-manifest.ts`) holds resolution, classes and threshold.
Methodology and results: [docs/detection-benchmark.md](../docs/detection-benchmark.md).

## Validation on US images

Check V1 of the study: does the detector count right on US lots, per source class and
resolution? Nobody has labelled the set yet, so there is no result. What the figures mean:
[docs/detection-benchmark.md](../docs/detection-benchmark.md), "Validation on US images".

```bash
python us_plan.py draw                    # → data/validation-us/: which sites and dates, fixed seed
```

The draw uses locations and image metadata only and loads no image. Two routes:

- **Public-domain aerial images (0.3 m)**, labelled with boxes in a blind folder:

  ```bash
  export TRAINING_DATA_DIR=$PWD/data/validation-us TRAINING_APP_MODELS_DIR=$PWD/data/validation-us/models
  python fetch_tiles.py data/validation-us/sites.csv
  ./start_studio.sh                       # every tile by hand, no suggestions
  python us_plan.py build                 # finished sites → data/validation-us/dataset, split "test"
  python evaluate.py --weights <best.pt> --split test --partial-test --no-map --sweep --json data/validation-us/tiles.json
  cd ../desktop-app && DETECTION_SWEEP_MODEL=<lot_vehicles.onnx> DETECTION_SWEEP_SPLIT=test \
    DETECTION_SWEEP_TILES=$TRAINING_DATA_DIR/dataset DETECTION_SWEEP_JSON=$TRAINING_DATA_DIR/bench.json npm run benchmark:detection
  ```

- **Images of the Esri archive**, satellite above all: add the stores of the plan in the
  app, open the dates listed, count each image by hand on the lot, with the
  detected vehicles hidden, then "Counting accuracy" → "Copy as CSV"
  (`pbpaste > data/validation-us/app-counts.csv`; up to about 500 images at a time).
  These images are never fetched here and never used for training, and the result is not
  published.

```bash
python us_plan.py status --app data/validation-us/app-counts.csv   # what is missing, also by fill
python us_report.py --app data/validation-us/app-counts.csv        # → us-validation.md and .json
python us_report.py --benchmark data/validation-us/bench.json --tiles data/validation-us/tiles.json
```

Run the last three without `TRAINING_DATA_DIR`. Weights and ONNX file must be the same
model. `select_sites.py` and `harvest_app.py` keep training sites 400 m away from the
plan, so a model fine-tuned later on US images can be judged on the same set. A set that
has chosen a threshold or a model is no longer unseen for that choice.

## Releasing a model

1. **Labels**: `snapshot.py take "message"` records the label files in a private git
   repository under `data/`. Dataset builds and training runs do it themselves.
2. **Blind check**: `gold.py` measures how far the assisted test labels lean on the
   model, with test sites labeled without suggestions.
3. **Training**: `train_candidates.py --tag 2026-12 --seeds 1 2 3` trains with the
   release recipe from the start weights. `package_job.py` packs the same job for a
   rented GPU, without the test split. Every run gets a passport with its ancestry.
4. **Candidate**: `release_candidate.py <run>` exports, scores the test sites once,
   compares with the shipped model and writes the model card. It refuses a model whose
   images may not be published, whose ancestry is unknown or contains research-only
   data, that includes private stores, or that counts worse.
5. **GitHub release**: the script prints the commands; the tag is
   `model-lot-vehicles-<version>`. Releases cannot be changed afterwards. The app
   downloads the address pinned in `desktop-app/src/shared/model-release.json`: a
   model release on GitHub or one commit on Hugging Face.
6. **Hugging Face**: see below.

### Publishing to the Hub

The workflow `.github/workflows/model-publish.yml` (by hand, on `main`) takes the bundle
from the GitHub release, verifies it, runs the ONNX once and uploads it with a one-hour
token. Set up once: create the model repo on huggingface.co, add this repository, branch
`main`, `model-publish.yml` and the environment `model-publish` as its Trusted Publisher,
and set the repository variable `HF_MODEL_REPO` to `<owner>/<repo>`. A local
`hub_publish.py upload` takes a write token from `HF_TOKEN` and needs
`pip install --require-hashes -r requirements-publish.txt`.

## On a MacBook

An M4 Air needs about 0.2 s per tile and epoch: 1,400 training tiles (80 sites with 80 %
in training, at the sizes above) take about 5 minutes per epoch and 60 epochs about 5
hours, before throttling. Keep it plugged in, start long runs with `caffeinate -i` and
resume an interrupted one with `python train.py --resume`. For a smoke test use
`python train.py --epochs 3 --fraction 0.1`.

Ultralytics' export check may downgrade `onnx` to a version with known security issues;
`YOLO_AUTOINSTALL=false` prevents that.

## Licences

- **Ultralytics** code and weights: AGPL-3.0, which is why the app is too.
- **DOTA** (start weights): images and annotations for academic use only. Whether that
  binds weights trained on them is unsettled; the model card says so.
- **Tiles**: public domain by default, otherwise what `tile_source.toml` states.
- **Store list**: © OpenStreetMap contributors, ODbL 1.0.

## Tests

```bash
python -m unittest discover -s tests              # no torch, no network; the torch tests are skipped without it
cd ../desktop-app && npx vitest run src/studio
```
