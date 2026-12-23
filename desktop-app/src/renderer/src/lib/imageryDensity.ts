import type { TFunction } from "i18next";
import { num } from "./format";

/**
 * What the free image archive (Esri Wayback) is likely to give a chain,
 * measured on 21 December 2026 at 100 random stores each of three chains
 * and scaled to all their stores: research/imagery_density/README.md. A
 * rough estimate, and no figure of any analysis.
 */

/** Stores with a usable image in the same quarter of two years, median. */
const PAIRS_PER_QUARTER: Readonly<Record<string, number>> = {
  WMT: 44,
  COST: 6,
  KR: 0,
};

/** The one measured chain whose stores, all together, may be enough. */
export const DENSEST_CHAIN = "WMT";

/** Seconds a store took from search to count: the two test runs so far. */
const SECONDS_PER_STORE = [45, 173] as const;

/** Stores compared per quarter for a share of a chain; null: not measured. */
export function expectedPairs(
  ticker: string,
  shareOfStores: number,
): number | null {
  const all = PAIRS_PER_QUARTER[ticker];
  return all == null ? null : Math.round(all * Math.min(1, shareOfStores));
}

/** How long counting that many stores takes, in the unit that suits. */
export function countingTime(stores: number): {
  unit: "minutes" | "hours" | "days";
  from: number;
  to: number;
} {
  const [fast, slow] = SECONDS_PER_STORE.map((s) => s * stores);
  const [unit, seconds] =
    slow < 7200
      ? (["minutes", 60] as const)
      : slow < 3 * 86_400
        ? (["hours", 3600] as const)
        : (["days", 86_400] as const);
  return {
    unit,
    from: Math.max(1, Math.round(fast / seconds)),
    to: Math.max(2, Math.round(slow / seconds)),
  };
}

/** The same as a sentence. */
export function countingTimeText(t: TFunction, stores: number): string {
  const { unit, from, to } = countingTime(stores);
  return t(`add.effort.${unit}`, { from: num(from), to: num(to) });
}
