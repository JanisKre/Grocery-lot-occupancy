import type { SourceClass } from "../image-series";
import type { FillMeasure } from "../types";
import { quarterIndex, yearEarlierIndex } from "./fiscal";

/**
 * From counts per store-image to the change in fill per chain and fiscal
 * quarter: research/SPECIFICATION.md, section 4, "Aggregation". The same
 * arithmetic as research/measurement/fill.py; a common reference case is
 * tested in both.
 */

/** Area of one parking space with its share of the aisle, m². */
export const SQM_PER_SPACE = 30;

/** Pairs below which a chain-quarter has no value. */
export const MIN_PAIRS = 30;
/** Pairs below which not even a thin, hollow point is given. */
export const MIN_THIN_PAIRS = 5;

/** Parking spaces of an outline, estimated from its area; not rounded. */
export function capacityOf(areaSqm: number): number {
  return areaSqm / SQM_PER_SPACE;
}

/** Null without a value. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
}

/** One image that may be used. */
export interface FillImage {
  store: string;
  /** Capture date, "YYYY-MM-DD". */
  captured: string;
  sourceClass: SourceClass;
  /** Which outline it was counted in (`outlineId`). */
  outline: string;
  count: number;
  capacity: number;
  /** The adjusted fill, share of capacity; absent: count ÷ capacity. */
  value?: number;
}

/** A store's value of one quarter, with the capacity it is weighted by. */
export interface StoreValue {
  store: string;
  value: number;
  capacity: number;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}

/** Mean fill and capacity per store, source class, outline and quarter. */
interface Cell {
  store: string;
  leg: string;
  quarter: number;
  fill: number;
  capacity: number;
}

function cells(images: readonly FillImage[], ends: readonly string[]): Cell[] {
  const placed = images.flatMap((image) => {
    const quarter = quarterIndex(ends, image.captured);
    return quarter == null ? [] : [{ image, quarter, leg: legOf(image) }];
  });
  return groupBy(placed, (p) => `${p.quarter} ${p.leg}`).map((group) => ({
    store: group[0].image.store,
    leg: group[0].leg,
    quarter: group[0].quarter,
    fill: mean(
      group.map((p) => p.image.value ?? p.image.count / p.image.capacity),
    ),
    capacity: mean(group.map((p) => p.image.capacity)),
  }));
}

/** Images are compared within a store, a source class and an outline. */
function legOf(image: FillImage): string {
  return JSON.stringify([image.store, image.sourceClass, image.outline]);
}

/** The images of a quarter and of the one a year earlier that form pairs. */
export function pairedImages(
  now: readonly FillImage[],
  earlier: readonly FillImage[],
): { now: FillImage[]; earlier: FillImage[] } {
  const legs = new Set(now.map(legOf));
  const before = new Set(earlier.map(legOf));
  return {
    now: now.filter((i) => before.has(legOf(i))),
    earlier: earlier.filter((i) => legs.has(legOf(i))),
  };
}

/** Averages the cells of a store in one quarter (both source classes). */
function perStore(
  rows: ReadonlyArray<StoreValue & { quarter: number }>,
): Map<number, StoreValue[]> {
  const out = new Map<number, StoreValue[]>();
  for (const group of groupBy(rows, (r) => `${r.quarter} ${r.store}`)) {
    const { quarter, store } = group[0];
    const list = out.get(quarter) ?? [];
    list.push({
      store,
      value: mean(group.map((r) => r.value)),
      capacity: mean(group.map((r) => r.capacity)),
    });
    out.set(quarter, list);
  }
  return out;
}

/** Mean fill (share of capacity) of every store with an image, per quarter. */
export function storeFills(
  images: readonly FillImage[],
  ends: readonly string[],
): Map<number, StoreValue[]> {
  return perStore(cells(images, ends).map((c) => ({ ...c, value: c.fill })));
}

/**
 * Same-store changes per quarter: the store's mean fill less its mean fill
 * four fiscal quarters earlier, both with the same outline and source class.
 * A store with a pair in both classes counts once, with their mean.
 */
export function sameStoreChanges(
  images: readonly FillImage[],
  ends: readonly string[],
): Map<number, StoreValue[]> {
  const all = cells(images, ends);
  const byKey = new Map(all.map((c) => [`${c.quarter} ${c.leg}`, c]));
  return perStore(
    all.flatMap((now) => {
      const earlier = yearEarlierIndex(ends, now.quarter);
      const before =
        earlier == null ? undefined : byKey.get(`${earlier} ${now.leg}`);
      return before ? [{ ...now, value: now.fill - before.fill }] : [];
    }),
  );
}

/** Capacity-weighted mean and its standard error (ratio estimator, n − 1). */
export function weightedMean(rows: readonly StoreValue[]): {
  value: number;
  se: number | null;
} {
  const total = rows.reduce((sum, r) => sum + r.capacity, 0);
  const value = rows.reduce((sum, r) => sum + r.capacity * r.value, 0) / total;
  const n = rows.length;
  const squares = rows.reduce(
    (sum, r) => sum + (r.capacity * (r.value - value)) ** 2,
    0,
  );
  return {
    value,
    se: n > 1 ? Math.sqrt((squares / total ** 2) * (n / (n - 1))) : null,
  };
}

/** A chain-quarter's figure in percent (points), or why there is none. */
export function fillMeasure(
  rows: readonly StoreValue[],
  needed: number = MIN_PAIRS,
): FillMeasure {
  const n = rows.length;
  const none = { value: null, se: null, thin: null, n, needed };
  if (n === 0) return { status: "none", ...none };
  const mean = weightedMean(rows);
  const value = 100 * mean.value;
  const se = mean.se == null ? null : 100 * mean.se;
  if (n >= needed) return { ...none, status: "ok", value, se };
  return n >= MIN_THIN_PAIRS
    ? { ...none, status: "thin", thin: { value, se } }
    : { ...none, status: "too-few" };
}
