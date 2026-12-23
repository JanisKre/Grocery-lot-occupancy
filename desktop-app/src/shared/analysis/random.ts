/** Random numbers that are the same on every computer. */

/** mulberry32: small, fast; the same as in research/measurement/fill.py. */
export function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The seed of every draw in the analysis (that of the study's sample). */
export const ANALYSIS_SEED = 20261221;

/**
 * The value below which `share` of a sorted list lies, interpolated between
 * neighbours. The list must not be empty.
 */
export function quantile(sorted: ArrayLike<number>, share: number): number {
  const at = share * (sorted.length - 1);
  const below = Math.floor(at);
  const above = Math.min(below + 1, sorted.length - 1);
  return sorted[below] + (at - below) * (sorted[above] - sorted[below]);
}
