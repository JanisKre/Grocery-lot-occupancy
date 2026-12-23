import type { Estimate, FillBasis, Verdict } from "../types";
import {
  MIN_CHAIN_QUARTERS,
  MIN_CHAINS,
  MIN_QUARTERS,
  comparablePoints,
  fisherInterval,
  pearson,
  pooledCorrelation,
  powerOf,
  spearman,
  type Interval,
  type PooledPoint,
} from "./stats";

/** From the points that may be used to an estimate with its verdict. */

/** The interval excludes zero or not; the size of r plays no part. */
export function verdictOf(interval: Interval): Verdict {
  return interval.low > 0 || interval.high < 0
    ? "points-to-link"
    : "no-clear-link";
}

function empty(
  part: Pick<
    Estimate,
    | "n"
    | "needed"
    | "chains"
    | "neededChains"
    | "reason"
    | "marketAdjusted"
    | "measure"
    | "power"
  >,
): Estimate {
  return {
    verdict: "too-few",
    r: null,
    low: null,
    high: null,
    rho: null,
    ...part,
  };
}

export interface Options {
  /** False for every window but the announcement's. */
  tested: boolean;
  marketAdjusted: boolean;
  /** Named with the verdict. */
  measure: FillBasis;
}

/** One chain: change in fill (x) and return (y) per quarter. */
export function chainEstimate(
  points: ReadonlyArray<{ x: number; y: number }>,
  { tested, marketAdjusted, measure }: Options,
): Estimate {
  const base = {
    measure,
    power: tested ? powerOf(points.length) : null,
    n: points.length,
    needed: MIN_QUARTERS,
    chains: 1,
    neededChains: 1,
    marketAdjusted,
  };
  if (!tested) return empty({ ...base, reason: "window-not-tested" });
  if (points.length < MIN_QUARTERS)
    return empty({ ...base, reason: "few-quarters" });
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const r = pearson(xs, ys);
  const interval = r == null ? null : fisherInterval(r, points.length);
  if (r == null || !interval) return empty({ ...base, reason: "no-variation" });
  return {
    ...base,
    verdict: verdictOf(interval),
    r,
    ...interval,
    rho: spearman(xs, ys),
    reason: null,
  };
}

/** All chains, each compared within its calendar quarter. */
export function pooledEstimate(
  points: readonly PooledPoint[],
  { tested, marketAdjusted, measure }: Options,
): Estimate {
  const used = comparablePoints(points);
  const chains = new Set(used.map((p) => p.chain)).size;
  const base = {
    measure,
    power: tested ? powerOf(used.length) : null,
    n: used.length,
    needed: MIN_CHAIN_QUARTERS,
    chains,
    neededChains: MIN_CHAINS,
    marketAdjusted,
  };
  if (!tested) return empty({ ...base, reason: "window-not-tested" });
  if (chains < MIN_CHAINS) return empty({ ...base, reason: "few-chains" });
  if (used.length < MIN_CHAIN_QUARTERS)
    return empty({ ...base, reason: "few-quarters" });
  const pooled = pooledCorrelation(points);
  if (!pooled) return empty({ ...base, reason: "no-variation" });
  return {
    ...base,
    verdict: verdictOf(pooled),
    r: pooled.r,
    low: pooled.low,
    high: pooled.high,
    rho: null,
    reason: null,
  };
}
