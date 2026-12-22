/**
 * The threshold sweep of a count: every image is counted at a range of
 * confidence thresholds, and every vehicle is stored with the set of
 * thresholds it is counted at, so the map can show the count at another
 * threshold without running the detector again. Quarterly figures always
 * use the study's fixed threshold.
 */

/**
 * Thresholds each image is counted at: 0.10 to 0.80 in steps of 0.01.
 * Below 0.10 the detector mostly adds clutter and the candidates per window
 * multiply; above 0.80 hardly a vehicle is left.
 */
export const SWEEP_MIN_THRESHOLD = 0.1;
export const SWEEP_MAX_THRESHOLD = 0.8;
export const SWEEP_THRESHOLD_STEP = 0.01;

/**
 * The sweep thresholds, ascending, with the study's own threshold among
 * them even where it lies off the grid or outside it.
 */
export function sweepThresholds(standard: number): number[] {
  const grid: number[] = [];
  const first = Math.round(SWEEP_MIN_THRESHOLD * 100);
  const last = Math.round(SWEEP_MAX_THRESHOLD * 100);
  for (let i = first; i <= last; i++) grid.push(i / 100);
  return grid.includes(standard)
    ? grid
    : [...grid, standard].sort((a, b) => a - b);
}

/** Index of the swept threshold nearest to `threshold` (the lower on a tie). */
export function sweepIndex(
  thresholds: readonly number[],
  threshold: number,
): number {
  let index = 0;
  for (let i = 1; i < thresholds.length; i++) {
    if (
      Math.abs(thresholds[i] - threshold) <
      Math.abs(thresholds[index] - threshold)
    ) {
      index = i;
    }
  }
  return index;
}

/** Whether a sweep bitset (`VehicleSweepBox.kept`) holds threshold `index`. */
export function keptAtIndex(kept: readonly number[], index: number): boolean {
  return (((kept[index >> 5] ?? 0) >>> (index & 31)) & 1) === 1;
}
