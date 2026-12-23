import type { BootstrapInterval } from "../types";
import type { StoreValue } from "./fill";
import { ANALYSIS_SEED, generator, quantile } from "./random";

export const BOOTSTRAP_DRAWS = 1_999;

/**
 * 95 % interval of the capacity-weighted mean change, percentage points:
 * the stores are drawn again with replacement, 1,999 times with a fixed
 * seed, and the middle 95 % of the means kept. Stores in one image share its
 * day, which this does not know. The same as in research/measurement/fill.py.
 */
export function bootstrapInterval(
  rows: readonly StoreValue[],
  needed: number,
): BootstrapInterval | null {
  const n = rows.length;
  if (n < Math.max(2, needed)) return null;
  const sorted = [...rows].sort((a, b) =>
    a.store < b.store ? -1 : a.store > b.store ? 1 : 0,
  );
  const weights = Float64Array.from(sorted, (r) => r.capacity);
  const products = Float64Array.from(sorted, (r) => r.capacity * r.value);
  const random = generator(ANALYSIS_SEED);
  const means = new Float64Array(BOOTSTRAP_DRAWS);
  for (let draw = 0; draw < BOOTSTRAP_DRAWS; draw++) {
    let weight = 0;
    let product = 0;
    for (let i = 0; i < n; i++) {
      const at = Math.floor(random() * n);
      weight += weights[at];
      product += products[at];
    }
    means[draw] = (100 * product) / weight;
  }
  means.sort();
  return {
    low: quantile(means, 0.025),
    high: quantile(means, 0.975),
    draws: BOOTSTRAP_DRAWS,
  };
}
