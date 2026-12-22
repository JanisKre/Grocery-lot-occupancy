---
name: data-quality
description: Keep vehicle counts, fill rates, price returns and every figure derived from them reproducible, explainable and source-aware.
---

# Data quality

- Every count keeps its image source, capture date, publication date,
  resolution, detector version, threshold and limitations. A figure derived
  from counts names how many stores and images it rests on.
- Price series keep source, retrieval date, file hash and whether they are
  adjusted for splits and dividends. A series is replaced as a whole.
- The shared logic in `desktop-app/src/shared/` and `research/measurement/`
  must give the same change in fill for the same counts; the reference
  vectors in the tests guard that. Change both together.
- A missing value stays missing and says why. Never fill a gap with zero,
  an average or an interpolated point.
- Below the minimum number of pairs or quarters no value or coefficient is
  shown. Never lower a minimum to make a chart look fuller.
- Never tune the detector, the threshold, the outline or a return window on
  returns or sales. Changes after looking at outcomes are exploratory and
  recorded in `research/SPECIFICATION.md`.
- Use deterministic fixtures. Synthetic data is marked as such on screen and
  in every export and never mixed with real stores.
