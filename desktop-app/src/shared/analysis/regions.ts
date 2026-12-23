import {
  REGIONS,
  type ChangeWeights,
  type Region,
  type RegionCoverage,
  type Store,
} from "../types";
import { MIN_THIN_PAIRS, weightedMean, type StoreValue } from "./fill";

/**
 * Whether the stores behind a figure are spread over the country like the
 * chain's stores in the watchlist, and the change of a quarter weighted in
 * other ways (research/SPECIFICATION.md, section 6, "Secondary analyses").
 */

/** The four regions of the US Census Bureau. */
const STATES: Record<Exclude<Region, "unknown">, string> = {
  northeast: "CT ME MA NH RI VT NJ NY PA",
  midwest: "IL IN MI OH WI IA KS MN MO NE ND SD",
  south: "DE FL GA MD NC SC VA DC WV AL KY MS TN AR LA OK TX",
  west: "AZ CO ID MT NV NM UT WY AK CA HI OR WA",
};
const REGION_OF = new Map(
  Object.entries(STATES).flatMap(([region, states]) =>
    states.split(" ").map((s) => [s, region as Region] as const),
  ),
);

/** `unknown` without a state, and for territories outside the regions. */
export function regionOf({ state }: Pick<Store, "state">): Region {
  return (state && REGION_OF.get(state)) || "unknown";
}

export function regionCoverage(
  stores: readonly Store[],
  paired: ReadonlySet<string>,
): RegionCoverage {
  return REGIONS.flatMap((region) => {
    const own = stores.filter((s) => regionOf(s) === region);
    return own.length === 0
      ? []
      : [
          {
            region,
            stores: own.length,
            paired: own.filter((s) => paired.has(s.id)).length,
          },
        ];
  });
}

/** Both null below `needed` pairs, like the change itself. */
export function changeWeights(
  changes: readonly StoreValue[],
  stores: readonly Store[],
  needed: number,
  neededPerRegion: number = MIN_THIN_PAIRS,
): ChangeWeights {
  if (changes.length < needed) return { equal: null, region: null };
  const equal =
    (100 * changes.reduce((s, c) => s + c.value, 0)) / changes.length;
  const of = new Map(stores.map((s) => [s.id, regionOf(s)]));
  let total = 0;
  let sum = 0;
  for (const region of REGIONS) {
    if (region === "unknown") continue;
    const count = stores.filter((s) => of.get(s.id) === region).length;
    if (count === 0) continue;
    const rows = changes.filter((c) => of.get(c.store) === region);
    if (rows.length < neededPerRegion) return { equal, region: null };
    total += count;
    sum += count * weightedMean(rows).value;
  }
  return { equal, region: total > 0 ? (100 * sum) / total : null };
}
