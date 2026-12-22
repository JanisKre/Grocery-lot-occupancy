import {
  estimateReasonOf,
  lotUnanswered,
} from "@shared/analysis/admissibility";
import type { Store, StoreOccupancy } from "@shared/types";
import type { StoreAim, StoreTab } from "@renderer/store/viewStore";

/**
 * Which lots a person still has to look at. An outline from OpenStreetMap
 * often covers the lot of a whole strip of shops, so the first question is
 * whether the lot is the store's own, the second whether the outline fits.
 * A lot known to be shared enters no figure and needs no second answer. Where
 * the map speaks against an own lot, the store is left out until somebody
 * answers (`lotUnanswered`).
 */
export function needsLotCheck(store: Store): boolean {
  if (!store.lot || store.ownLot === false) return false;
  return store.ownLot == null || store.lot.needsCheck;
}

/** The lots to check, those left out until then first. */
export function lotsToCheck(stores: readonly Store[]): Store[] {
  const open = stores.filter(needsLotCheck);
  return [
    ...open.filter((s) => lotUnanswered(s)),
    ...open.filter((s) => !lotUnanswered(s)),
  ];
}

/**
 * What only a person can say or draw at a store before it counts, and where
 * its details open for that; null: nothing. The rest is optional.
 */
export function toAnswer(
  store: Store,
  occupancy: StoreOccupancy | undefined,
): { tab: StoreTab; aim?: StoreAim } | null {
  if (!store.lot && store.lotLookup) return { tab: "lot", aim: "draw" };
  if (store.ownLot === false) return null;
  const estimate = estimateReasonOf(store);
  if (estimate === "not-mapped") return { tab: "lot", aim: "draw" };
  // The map is asked again first: nothing for a person to do.
  if (estimate) return null;
  if (lotUnanswered(store)) return { tab: "lot" };
  if ((occupancy?.toConfirm ?? 0) > 0) return { tab: "time", aim: "confirm" };
  return null;
}

/** The stores that wait for an answer. */
export function storesToAnswer(
  stores: readonly Store[],
  byStore: ReadonlyMap<string, StoreOccupancy>,
): Store[] {
  return stores.filter((s) => toAnswer(s, byStore.get(s.id)) != null);
}
