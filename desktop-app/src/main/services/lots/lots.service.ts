import type { LotCandidates, StoreRef } from "@shared/ipc-schema";
import { StoreSchema, type Store } from "@shared/types";
import {
  putStores,
  readStore,
  storesWithParking,
} from "../../db/watchlists.repo";
import { otherStoresNear } from "../reference/catalogue";
import { findLots, storeBuilding } from "./lot-finder";
import { openingTag, type OsmSurroundings } from "./osm-areas";

/**
 * The parking areas of a store, checked against other stores: those of the
 * bundled list, and those of the watchlist that have the same area.
 */

/** Farther than any lot of a store reaches. */
const NEAR_M = 1_000;

/** Other stores of the watchlist with one of the areas suggested here. */
function claimants(ref: StoreRef, { candidates }: LotCandidates): Store[] {
  const areas = candidates.filter((c) => c.suggested).map((c) => c.osm);
  return storesWithParking(ref.watchlistId, areas).filter(
    (store) => store.id !== ref.storeId,
  );
}

export function lotsOfStore(
  watchlistId: string,
  store: Store,
  around: OsmSurroundings,
): LotCandidates {
  const { id: storeId, lat, lon } = store;
  const found = findLots(around, lat, lon, otherStoresNear(store, NEAR_M));
  if (
    found.mayBeShared.includes("other-store") ||
    claimants({ watchlistId, storeId }, found).length === 0
  )
    return found;
  return { ...found, mayBeShared: [...found.mayBeShared, "other-store"] };
}

/**
 * Puts the question to the other stores with the same area too, unless it
 * was answered there. Returns the stores changed.
 */
export function flagClaimants(ref: StoreRef, found: LotCandidates): Store[] {
  const flagged = claimants(ref, found).flatMap((store): Store[] => {
    const signs = store.lot!.mayBeShared ?? [];
    if (store.ownLot != null || signs.includes("other-store")) return [];
    const lot = { ...store.lot!, mayBeShared: [...signs, "other-store"] };
    return [{ ...store, lot } as Store];
  });
  if (flagged.length > 0) putStores(ref.watchlistId, flagged);
  return flagged;
}

/** A real year, month or day; "~1990" or "C20" is none. */
function readDate(text: string | undefined): string | null {
  const parsed = StoreSchema.shape.openedOn.safeParse(text);
  if (!parsed.success || !parsed.data) return null;
  const day = parsed.data.padEnd(10, "-01");
  // The 30th of February would become the 1st or 2nd of March.
  return new Date(`${day}T00:00:00Z`).toISOString().startsWith(day)
    ? parsed.data
    : null;
}

/**
 * When the store opened, as far as the map says: the later of the dates of
 * its own shop entry and of its building.
 */
export function openingDate(
  store: Pick<Store, "lat" | "lon" | "osm">,
  around: OsmSurroundings,
): string | null {
  const building = storeBuilding(around.buildings, [store.lon, store.lat]);
  const shop = around.openings?.find((o) => o.osm === store.osm);
  return (
    [building && openingTag(building.tags), shop?.date]
      .flatMap((text) => readDate(text ?? undefined) ?? [])
      .sort()
      .at(-1) ?? null
  );
}

/** Keeps the opening date a lookup came across. */
export function noteOpening(ref: StoreRef, around: OsmSurroundings): void {
  const store = readStore(ref.watchlistId, ref.storeId);
  const openedOn = store && openingDate(store, around);
  if (openedOn && openedOn !== store.openedOn)
    putStores(ref.watchlistId, [{ ...store, openedOn }]);
}
