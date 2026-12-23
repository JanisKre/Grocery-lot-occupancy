import type { Power } from "../types";

/**
 * How strongly two series go together, with an interval, and nothing else:
 * no p-values, no fitted lines, no search for a best lag.
 */

/** Quarters one chain needs for a coefficient. */
export const MIN_QUARTERS = 12;
/** Chains and chain-quarters the pooled coefficient needs. */
export const MIN_CHAINS = 8;
export const MIN_CHAIN_QUARTERS = 40;
/** Chains a calendar quarter needs to be compared within. */
export const MIN_CHAINS_PER_QUARTER = 3;

const Z_975 = 1.959964;
/** Differences this small, relative to the values, are rounding. */
const EPSILON = 1e-12;

export interface Interval {
  low: number;
  high: number;
}

function mean(values: readonly number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** Pearson's r; null with fewer than two points or a constant series. */
export function pearson(
  xs: readonly number[],
  ys: readonly number[],
): number | null {
  if (xs.length !== ys.length) throw new RangeError("series differ in length");
  if (xs.length < 2) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  let scaleX = 0;
  let scaleY = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
    scaleX += xs[i] * xs[i];
    scaleY += ys[i] * ys[i];
  }
  if (sxx <= EPSILON * scaleX || syy <= EPSILON * scaleY) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/** Ranks from 1, ties sharing the mean of their ranks. */
export function midRanks(values: readonly number[]): number[] {
  const order = values
    .map((v, i) => [v, i] as const)
    .sort((a, b) => a[0] - b[0]);
  const ranks = new Array<number>(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) ranks[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return ranks;
}

/** Spearman's rank correlation: Pearson on mid-ranks. */
export function spearman(
  xs: readonly number[],
  ys: readonly number[],
): number | null {
  return pearson(midRanks(xs), midRanks(ys));
}

function intervalAround(r: number, halfWidth: number): Interval | null {
  if (Math.abs(r) > 1 - EPSILON || !Number.isFinite(halfWidth)) return null;
  const z = Math.atanh(r);
  return { low: Math.tanh(z - halfWidth), high: Math.tanh(z + halfWidth) };
}

/** 95 % interval of r (Fisher), assuming independent quarters. */
export function fisherInterval(r: number, n: number): Interval | null {
  return n > 3 ? intervalAround(r, Z_975 / Math.sqrt(n - 3)) : null;
}

/** 80 % power. */
const Z_80 = 0.841621;
/** Small, medium and large by convention (Cohen 1988); not from any data. */
export const REFERENCE_R = [0.1, 0.3, 0.5] as const;

/**
 * What `n` independent quarters can show, two-sided at 5 % with 80 % power,
 * and how many it takes for reference sizes of r (Fisher's z).
 */
export function powerOf(n: number): Power {
  const reach = Z_975 + Z_80;
  return {
    detectable: n > 3 ? Math.tanh(reach / Math.sqrt(n - 3)) : null,
    needed: REFERENCE_R.map((r) => ({
      r,
      n: Math.ceil((reach / Math.atanh(r)) ** 2 + 3),
    })),
  };
}

// --- Student's t ----------------------------------------------------------------

function logGamma(x: number): number {
  // Lanczos approximation, g = 7.
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  const y = x - 1;
  const t = y + 7.5;
  const sum = c.slice(1).reduce((s, v, i) => s + v / (y + i + 1), c[0]);
  return (
    0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(sum)
  );
}

/** Regularised incomplete beta function (continued fraction). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  const front = Math.exp(
    logGamma(a + b) -
      logGamma(a) -
      logGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  const tiny = 1e-300;
  const guard = (v: number): number => (Math.abs(v) < tiny ? tiny : v);
  let c = 1;
  let d = 1 / guard(1 - ((a + b) * x) / (a + 1));
  let f = d;
  for (let m = 1; m <= 500; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / guard(1 + even * d);
    c = guard(1 + even / c);
    f *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / guard(1 + odd * d);
    c = guard(1 + odd / c);
    f *= d * c;
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return (front * f) / a;
}

/** The value a t-distributed number stays below with 97.5 %. */
export function tQuantile975(df: number): number {
  const above = (t: number): number =>
    0.5 * incompleteBeta(df / (df + t * t), df / 2, 0.5);
  let lo = 0;
  let hi = 1_000;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (above(mid) > 0.025) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// --- Pooled over chains -------------------------------------------------------------

export interface PooledPoint {
  chain: string;
  /** Calendar quarter the points are compared within. */
  quarter: string;
  x: number;
  y: number;
}

export interface PooledCorrelation extends Interval {
  r: number;
  /** Standard error of atanh(r), from leaving out one chain at a time. */
  se: number;
}

/** Points of the calendar quarters with at least three chains. */
export function comparablePoints(
  points: readonly PooledPoint[],
): PooledPoint[] {
  const chains = new Map<string, Set<string>>();
  for (const p of points) {
    const set = chains.get(p.quarter) ?? new Set();
    chains.set(p.quarter, set.add(p.chain));
  }
  return points.filter(
    (p) => chains.get(p.quarter)!.size >= MIN_CHAINS_PER_QUARTER,
  );
}

function demeanedCorrelation(points: readonly PooledPoint[]): number | null {
  const used = comparablePoints(points);
  const sums = new Map<string, { n: number; x: number; y: number }>();
  for (const p of used) {
    const s = sums.get(p.quarter) ?? { n: 0, x: 0, y: 0 };
    s.n++;
    s.x += p.x;
    s.y += p.y;
    sums.set(p.quarter, s);
  }
  const centred = (p: PooledPoint, axis: "x" | "y"): number => {
    const s = sums.get(p.quarter)!;
    return p[axis] - s[axis] / s.n;
  };
  return pearson(
    used.map((p) => centred(p, "x")),
    used.map((p) => centred(p, "y")),
  );
}

/**
 * Correlation of all chains after taking out each calendar quarter's mean,
 * with a 95 % interval that leaves out one chain at a time (the quarters of
 * one chain are not independent). Null where it cannot be computed.
 */
export function pooledCorrelation(
  points: readonly PooledPoint[],
): PooledCorrelation | null {
  const r = demeanedCorrelation(points);
  const chains = [...new Set(comparablePoints(points).map((p) => p.chain))];
  const f = chains.length;
  if (r == null || f < 2) return null;
  const zs: number[] = [];
  for (const chain of chains) {
    const left = demeanedCorrelation(points.filter((p) => p.chain !== chain));
    if (left == null || Math.abs(left) > 1 - EPSILON) return null;
    zs.push(Math.atanh(left));
  }
  const average = mean(zs);
  const se = Math.sqrt(
    ((f - 1) / f) * zs.reduce((s, z) => s + (z - average) ** 2, 0),
  );
  const interval = intervalAround(r, tQuantile975(f - 1) * se);
  return interval ? { r, se, ...interval } : null;
}
