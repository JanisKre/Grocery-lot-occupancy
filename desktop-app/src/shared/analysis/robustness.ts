import type {
  ChainQuarter,
  ClosedDays,
  Estimate,
  OtherChainPlacebo,
  PlaceboShift,
  Robustness,
  Segment,
} from "../types";
import { chainEstimate, pooledEstimate, type Options } from "./estimates";
import { median } from "./fill";
import { yearEarlierIndex } from "./fiscal";
import { ANALYSIS_SEED, generator, quantile } from "./random";
import {
  MIN_CHAINS,
  MIN_CHAINS_PER_QUARTER,
  MIN_CHAIN_QUARTERS,
  MIN_QUARTERS,
  pearson,
  type PooledPoint,
} from "./stats";

/**
 * Checks in which nothing should show, and one whose answer is known. All
 * start from the quarters of the estimate itself (`inEstimate`), which never
 * include a held-out one: a held-out return cannot get in, opened or not. The
 * fill of a held-out quarter is not used here either.
 */

export interface RobustChain {
  ticker: string;
  segment: Segment | null;
  /** The chain's fiscal quarter ends, oldest first. */
  ends: readonly string[];
  quarters: readonly ChainQuarter[];
}

/** One counted image, as far as closing days are concerned. */
export interface DayFill {
  store: string;
  /** Percent of capacity. */
  fill: number;
}

/** Images of closing days below which no value is given. */
export const MIN_CLOSED_IMAGES = 10;
export const PLACEBO_DRAWS = 999;

const inSample = (q: ChainQuarter): boolean =>
  !q.heldOut && q.change.value != null;

// --- Fill of a later quarter ---------------------------------------------------------

/** Index of the quarter the shifted fill comes from; null: a gap between. */
function shiftedIndex(
  ends: readonly string[],
  index: number,
  shift: PlaceboShift,
): number | null {
  if (shift === "quarter-later") {
    // The year ending with the next quarter holds this one: no gap there.
    return yearEarlierIndex(ends, index + 1) != null ? index + 1 : null;
  }
  return yearEarlierIndex(ends, index + 4) != null &&
    yearEarlierIndex(ends, index + 8) != null
    ? index + 8
    : null;
}

function shiftedPoints(
  { ticker, ends, quarters }: RobustChain,
  shift: PlaceboShift,
): PooledPoint[] {
  const byEnd = new Map(quarters.map((q) => [q.periodEnd, q]));
  return quarters.flatMap((q) => {
    if (!q.inEstimate) return [];
    const at = shiftedIndex(ends, ends.indexOf(q.periodEnd), shift);
    const later = at == null ? undefined : byEnd.get(ends[at]);
    return later && inSample(later)
      ? [
          {
            chain: ticker,
            quarter: q.calendarQuarter,
            x: later.change.value!,
            y: q.return.value!,
          },
        ]
      : [];
  });
}

// --- Fill of another chain -------------------------------------------------------------

interface SwapPoint {
  chain: string;
  quarter: string;
  x: number;
  y: number;
  /** Changes of the other chains of the segment in the calendar quarter. */
  others: number[];
}

function swapPoints(
  shown: readonly RobustChain[],
  all: readonly RobustChain[],
): SwapPoint[] {
  const donors = new Map<string, Array<{ ticker: string; x: number }>>();
  const keyOf = (c: RobustChain, q: ChainQuarter): string =>
    `${c.segment} ${q.calendarQuarter}`;
  for (const chain of all) {
    if (!chain.segment) continue;
    for (const q of chain.quarters) {
      if (!inSample(q)) continue;
      const list = donors.get(keyOf(chain, q)) ?? [];
      list.push({ ticker: chain.ticker, x: q.change.value! });
      donors.set(keyOf(chain, q), list);
    }
  }
  return shown.flatMap((chain) =>
    chain.quarters.flatMap((q) => {
      if (!q.inEstimate) return [];
      const others = (donors.get(keyOf(chain, q)) ?? []).flatMap((d) =>
        d.ticker === chain.ticker ? [] : [d.x],
      );
      return others.length > 0
        ? [
            {
              chain: chain.ticker,
              quarter: q.calendarQuarter,
              x: q.change.value!,
              y: q.return.value!,
              others,
            },
          ]
        : [];
    }),
  );
}

/** Calendar quarters that keep enough chains to be compared within. */
function comparable(points: readonly SwapPoint[]): SwapPoint[] {
  const chains = new Map<string, Set<string>>();
  for (const p of points)
    chains.set(p.quarter, (chains.get(p.quarter) ?? new Set()).add(p.chain));
  return points.filter(
    (p) => chains.get(p.quarter)!.size >= MIN_CHAINS_PER_QUARTER,
  );
}

/** Values less the mean of their group. */
function centred(values: readonly number[], groups: Int32Array): number[] {
  const sums = new Float64Array(values.length);
  const counts = new Float64Array(values.length);
  values.forEach((v, i) => {
    sums[groups[i]] += v;
    counts[groups[i]]++;
  });
  return values.map((v, i) => v - sums[groups[i]] / counts[groups[i]]);
}

function otherChain(
  candidates: readonly SwapPoint[],
  pooled: boolean,
): OtherChainPlacebo {
  const points = pooled ? comparable(candidates) : candidates;
  const chains = new Set(points.map((p) => p.chain)).size;
  const needed = pooled ? MIN_CHAIN_QUARTERS : MIN_QUARTERS;
  const neededChains = pooled ? MIN_CHAINS : 1;
  const base = { draws: 0, n: points.length, needed, chains, neededChains };
  const none = { r: null, median: null, low: null, high: null, ...base };
  if (pooled && chains < neededChains) return { ...none, reason: "few-chains" };
  if (points.length < needed) return { ...none, reason: "few-quarters" };

  const ids = new Map<string, number>();
  const groups = Int32Array.from(points, (p) => {
    if (!pooled) return 0;
    if (!ids.has(p.quarter)) ids.set(p.quarter, ids.size);
    return ids.get(p.quarter)!;
  });
  const correlate = (xs: number[], ys: number[]): number | null =>
    pearson(pooled ? centred(xs, groups) : xs, ys);
  const returns = points.map((p) => p.y);
  const ys = pooled ? centred(returns, groups) : returns;
  const random = generator(ANALYSIS_SEED);
  const rs: number[] = [];
  for (let draw = 0; draw < PLACEBO_DRAWS; draw++) {
    const xs = points.map(
      (p) => p.others[Math.floor(random() * p.others.length)],
    );
    const r = correlate(xs, ys);
    if (r != null) rs.push(r);
  }
  const r = correlate(
    points.map((p) => p.x),
    ys,
  );
  if (r == null || rs.length < PLACEBO_DRAWS)
    return { ...none, reason: "no-variation" };
  rs.sort((a, b) => a - b);
  return {
    ...base,
    r,
    median: quantile(rs, 0.5),
    low: quantile(rs, 0.025),
    high: quantile(rs, 0.975),
    draws: PLACEBO_DRAWS,
    reason: null,
  };
}

// --- Days on which the chain is closed ---------------------------------------------------

export function closedDays(
  closed: readonly DayFill[],
  open: readonly DayFill[],
): ClosedDays {
  const stores = new Set(closed.map((i) => i.store));
  const enough = closed.length >= MIN_CLOSED_IMAGES;
  return {
    images: closed.length,
    stores: stores.size,
    needed: MIN_CLOSED_IMAGES,
    fill: enough ? median(closed.map((i) => i.fill)) : null,
    openFill: enough
      ? median(open.filter((i) => stores.has(i.store)).map((i) => i.fill))
      : null,
  };
}

// --- Together ----------------------------------------------------------------------------------

/** `shown`: one chain, or all of them for the estimate over all chains. */
export function robustnessOf(
  shown: readonly RobustChain[],
  all: readonly RobustChain[],
  pooled: boolean,
  closed: ClosedDays,
  options: Options,
): Robustness | null {
  if (!options.tested) return null;
  const estimate = (points: PooledPoint[]): Estimate =>
    pooled ? pooledEstimate(points, options) : chainEstimate(points, options);
  const shifts = ["quarter-later", "two-years-later"] as const;
  return {
    shifts: shifts.map((shift) => ({
      shift,
      estimate: estimate(shown.flatMap((c) => shiftedPoints(c, shift))),
    })),
    otherChain: otherChain(swapPoints(shown, all), pooled),
    closedDays: closed,
  };
}
