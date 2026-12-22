# Vehicle detector: how it counts and how well

The app counts vehicles with `lot_vehicles`, a YOLO11s model with oriented
boxes and one class, `vehicle`. This note says what the detector does with an
image, what was measured, and what was not.

**The short version.** On aerial images of vehicle lots in Germany at 0.1 m
per pixel the count is off by about 7 vehicles per site, 4.9 % of all
vehicles, and about 4 % too low.
**On US store parking lots and on satellite images it has not been measured.**
Until the hand-label check of the study is done
(`research/SPECIFICATION.md`), every figure in the app that rests on
satellite images says so.

## Pipeline

1. Capture the lot as a mosaic of tiles.
2. Resample it to the model's ground resolution (`gsdM` in the manifest,
   0.10 m per pixel).
3. Cut it into full-size windows with 30 % overlap, but at least the longest
   plausible vehicle of 16 m. A mosaic smaller than one window is padded,
   never enlarged.
4. Run the model and decode the oriented boxes.
5. Keep a detection if its score reaches the threshold and its size is
   plausible: at least 1.2 m wide, at most 16 m long, aspect ratio up to 5.
6. Remove duplicates (IoU of 0.5 or more, or 0.7 or more of the smaller box,
   which catches vehicles cut at a window seam).
7. Drop boxes whose centre lies 2 m or more inside a building footprint from
   OpenStreetMap: rooftop units and solar panels otherwise read as cars.
   Multi-storey and rooftop car parks are exempt.
8. Keep boxes whose centre lies inside the lot outline.

Model, version, threshold, resolution and any resampling are stored with
every count.

**Checksums.** A model is loaded only if its manifest carries a SHA-256 that
the file matches. The release model, version 2026-12-22.3, is pinned in
`desktop-app/src/shared/model-release.json`: the address of one fixed
revision on [Hugging Face](https://huggingface.co/JanisKre/dealer-vehicles-obb),
where it is published with its model card, and its checksum. The app stores it
as `lot_vehicles`. A model installed from the
training studio is loaded too, and its counts say that it is not the release
model.

## What was measured

60 test sites with 8,006 vehicles, aerial surveys of vehicle lots in Germany
at 0.1 m per pixel, none of them used for training or for choosing the
threshold. Counted once with the app's own pipeline without outline and roof
mask, at the model's fixed threshold of **0.55**, which was chosen on separate
validation sites. Intervals are 95 % bootstrap intervals over sites. The
figures come from the published model card.

| | 20 best-labelled sites | Other 40 sites |
| --- | --- | --- |
| Vehicles | 2,880 | 5,126 |
| Summed absolute error | **4.9 %** (3.1–7.4) | 3.3 % (2.4–4.5) |
| Bias | **−3.7 %** (−6.5 to −1.4) | 0.0 % (−1.5 to +1.4) |
| Mean error per site, vehicles | 7.1 (5.4–8.8) | 4.2 (3.2–5.5) |
| Sites within 10 % | 16 of 20 | 36 of 40 |

The first column is the result: those labels were corrected in a second, blind
pass. The other 40 sites keep labels that began as model suggestions, so their
lower error should not be quoted alone. Small lots are the hardest: 8.1 % error
and −4.9 % bias on the 20 smallest sites.

The model is not shown to count better than its predecessor
(`2026-11-19-round-02`, threshold 0.30): the difference is −0.4 vehicles per
site (−1.7 to +0.8). It replaces it because its weights do not descend from a
model trained on research-only images.

**Coarser images lose vehicles.** Measured with the predecessor at threshold
0.30 on 20 sites with 2,813 vehicles, 9 of which it had seen in training; not
repeated with the current model. The tiles were shrunk and enlarged again the
way the app does it. Intervals are 90 % intervals:

| Resolution | Vehicles against 0.10 m | Mean error per site | Sites within 10 % |
| --- | --- | --- | --- |
| 0.20 m | +0.4 % | 8.4 (6.7–10.2) | 95 % |
| 0.25 m | −2.1 % | 7.3 (5.3–9.4) | 85 % |
| 0.30 m | −3.4 % | 9.1 (6.7–11.8) | 75 % |
| 0.40 m | −10.5 % | 13.7 (9.1–19.2) | 60 % |
| 0.50 m | −22.9 % | 29.6 (20.4–39.6) | 45 % |

A shrunk aerial image is not a satellite scene: real scenes are also taken at
an angle and compressed differently, so they probably cost more. This is why
the study admits images up to 0.35 m, compares a store only with itself, and
never mixes an aerial with a satellite count.

## Limits

- Only vehicles visible from above on the day of the image. Vehicles under
  roofs, canopies or dense trees are missing.
- A count cannot tell customers from staff, or this store's customers from
  the neighbour's on a shared lot.
- The labels began as model suggestions corrected by one person; where a box
  is ambiguous they may lean towards the model.
- A count is an estimate, not an inventory.

## Evaluation protocol

A model is scored once on held-out test sites through the app's pipeline.
Targets: summed absolute error at most 10 % of the vehicles, bias within
±5 %, not worse than the current model by more than 1 vehicle per site. The
threshold is chosen on validation sites before the test sites are opened.
`training/README.md` has the commands. A new model changes every count:
recount all images of a watchlist with one model before comparing quarters.
