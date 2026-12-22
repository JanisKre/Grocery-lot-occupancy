import { lotUnanswered } from "@shared/analysis/admissibility";
import type { Store } from "@shared/types";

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

/** OpenStreetMap has not been asked for this store's lot, or in vain. */
export function needsLookup(store: Store): boolean {
  return !store.lot && !store.lotLookup;
}

/** The lots to check, those left out until then first. */
export function lotsToCheck(stores: readonly Store[]): Store[] {
  const open = stores.filter(needsLotCheck);
  return [
    ...open.filter((s) => lotUnanswered(s)),
    ...open.filter((s) => !lotUnanswered(s)),
  ];
}
