import type { LotCandidate, LotCandidates, StoreRef } from "@shared/ipc-schema";
import { StoreSchema, type LotOutline, type Store } from "@shared/types";
import { putStores, readStore, storesNear } from "../../db/watchlists.repo";
import { otherStoresNear } from "../reference/catalogue";
import { overlapSqm } from "./geometry";
import { estimatedOutline, findLots, storeBuilding } from "./lot-finder";
import { openingTag, type OsmSurroundings } from "./osm-areas";

/**
 * The parking areas of a store, checked against other stores: those of the
 * bundled list, and those of the watchlist that have the same area.
 */

/** Farther than any lot of a store reaches. */
const NEAR_M = 1_000;
/** Two stores at one parking area are nearer to each other than this. */
const CLAIMANTS_M = 2_000;

type Place = StoreRef & Pick<Store, "lat" | "lon">;

/** Two readings of one area differ by less: the full data and the tiles. */
const SAME_AREA_SHARE = 0.5;

function sameArea(area: LotCandidate, { osm, polygon }: LotOutline): boolean {
  if (osm?.includes(area.osm)) return true;
  try {
    return overlapSqm(area.polygon, polygon) > SAME_AREA_SHARE * area.areaSqm;
  } catch {
    return false; // a malformed outline
  }
}

/** Other stores of the watchlist with one of the areas suggested here. */
function claimants(
  { watchlistId, storeId, lat, lon }: Place,
  { candidates }: LotCandidates,
): Store[] {
  const areas = candidates.filter((c) => c.suggested);
  if (areas.length === 0) return [];
  return storesNear(watchlistId, lat, lon, CLAIMANTS_M).filter(
    ({ id, lot }) =>
      id !== storeId &&
      lot?.source === "osm" &&
      areas.some((area) => sameArea(area, lot)),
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
    claimants({ watchlistId, storeId, lat, lon }, found).length === 0
  )
    return found;
  return { ...found, mayBeShared: [...found.mayBeShared, "other-store"] };
}

/** The area to count a store in for now where no lot is mapped. */
export function estimateLot(
  store: Store,
  around: OsmSurroundings,
): LotOutline | null {
  const others = otherStoresNear(store, NEAR_M);
  return estimatedOutline(around, store.lat, store.lon, others);
}

/**
 * Puts the question to the other stores with the same area too, unless it
 * was answered there. Returns the stores changed.
 */
export function flagClaimants(place: Place, found: LotCandidates): Store[] {
  const flagged = claimants(place, found).flatMap((store): Store[] => {
    const signs = store.lot!.mayBeShared ?? [];
    if (store.ownLot != null || signs.includes("other-store")) return [];
    const lot = { ...store.lot!, mayBeShared: [...signs, "other-store"] };
    return [{ ...store, lot } as Store];
  });
  if (flagged.length > 0) putStores(place.watchlistId, flagged);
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
