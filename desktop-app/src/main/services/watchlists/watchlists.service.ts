import { randomUUID } from "node:crypto";
import { geometryAreaSqm } from "@shared/boundary-geometry-utils";
import { estimateReasonOf, lotEstimated } from "@shared/analysis/admissibility";
import { dedupeStores, type StoreIdentity } from "@shared/dedupe";
import { appError } from "@shared/errors";
import { haversineM } from "@shared/geo";
import type { IpcResponse, StoreRef } from "@shared/ipc-schema";
import {
  WATCHLIST_MAX_STORES,
  type BoundaryGeometry,
  type BoundaryPeriod,
  type LotOutline,
  type Store,
  type StoreInput,
  type StorePatch,
  type Watchlist,
  type WatchlistSummary,
  MERGED_STORES_MAX,
  type MergedStore,
} from "@shared/types";
import { clearSeries } from "../../db/image-series.repo";
import {
  deleteStores,
  deleteWatchlistRow,
  insertWatchlist,
  listWatchlistRows,
  putStores,
  readStore,
  readStores,
  readWatchlistHead,
  renameWatchlistRow,
  type WatchlistHead,
} from "../../db/watchlists.repo";
import { scans } from "../image-series";
import { ANCHOR_MOVE_M } from "../image-series/scan.service";
import { outlineProblem, overlapSqm } from "../lots/geometry";
import { withCountedSpaces } from "../lots/mapped-spaces";
import { keptSurroundings } from "../lots/osm-areas";
import { firmOf } from "../reference/catalogue";
import { example } from "./example";

/** Watchlists and changes to their stores. */

const EXAMPLE_NAME = "Synthetic example";

function headOf(watchlistId: string): WatchlistHead {
  const head = readWatchlistHead(watchlistId);
  if (!head) throw appError("NOT_FOUND", "The watchlist does not exist.");
  return head;
}

/** The watchlist's head; refused for the synthetic example. */
export function editableHead(watchlistId: string): WatchlistHead {
  const head = headOf(watchlistId);
  if (head.synthetic)
    throw appError(
      "SYNTHETIC_READONLY",
      "The synthetic example cannot be changed.",
    );
  return head;
}

function withStores(head: WatchlistHead): Watchlist {
  return {
    ...head,
    stores: head.synthetic ? [...example().stores] : readStores(head.id),
  };
}

export function listWatchlists(): WatchlistSummary[] {
  return listWatchlistRows().map((row) =>
    row.synthetic ? { ...row, stores: example().stores.length } : row,
  );
}

export function loadWatchlist(watchlistId: string): Watchlist | null {
  const head = readWatchlistHead(watchlistId);
  return head && withStores(head);
}

/** The watchlist with its stores; an error when it was deleted. */
export function requireWatchlist(watchlistId: string): Watchlist {
  return withStores(headOf(watchlistId));
}

/** A store of an editable watchlist. */
export function requireStore({ watchlistId, storeId }: StoreRef): Store {
  editableHead(watchlistId);
  const store = readStore(watchlistId, storeId);
  if (!store)
    throw appError("NOT_FOUND", "The watchlist does not hold the store.");
  return store;
}

function assertRoom(stores: number): void {
  if (stores > WATCHLIST_MAX_STORES)
    throw appError(
      "WATCHLIST_FULL",
      `A watchlist holds ${WATCHLIST_MAX_STORES} stores at most.`,
    );
}

/** A chain or brand of the bundled list brings its ticker with it. */
function newStore(input: StoreInput): Store {
  const { chain, banner, name } = input;
  return {
    ...input,
    ticker: input.ticker ?? firmOf([chain, banner, name])?.ticker ?? null,
    id: randomUUID(),
    addedAt: new Date().toISOString(),
  };
}

/** Stores a new watchlist as it is given, with a fresh id. */
export function insertNew(name: string, stores: readonly Store[]): Watchlist {
  assertRoom(stores.length);
  const now = new Date().toISOString();
  const head = {
    id: randomUUID(),
    name,
    createdAt: now,
    updatedAt: now,
    synthetic: false,
  };
  insertWatchlist(head, stores);
  return requireWatchlist(head.id);
}

export function createWatchlist(
  name: string,
  inputs: readonly StoreInput[],
): Watchlist {
  return insertNew(name, dedupeStores([], inputs).unique.map(newStore));
}

/** Opens the synthetic example; there is one. */
export function createExample(): Watchlist {
  const existing = listWatchlistRows().find((row) => row.synthetic);
  if (existing) return requireWatchlist(existing.id);
  const now = new Date().toISOString();
  const id = randomUUID();
  insertWatchlist(
    { id, name: EXAMPLE_NAME, createdAt: now, updatedAt: now, synthetic: true },
    [],
  );
  return requireWatchlist(id);
}

export function renameWatchlist(
  watchlistId: string,
  name: string,
): WatchlistSummary {
  headOf(watchlistId);
  renameWatchlistRow(watchlistId, name);
  return listWatchlists().find((row) => row.id === watchlistId)!;
}

export function deleteWatchlist(watchlistId: string): void {
  scans.cancelWatchlist(watchlistId);
  deleteWatchlistRow(watchlistId);
}

export function addStores(
  watchlistId: string,
  inputs: readonly StoreInput[],
): IpcResponse["stores:add"] {
  editableHead(watchlistId);
  const existing = readStores(watchlistId);
  const { unique, duplicates } = dedupeStores(existing, inputs);
  assertRoom(existing.length + unique.length);
  const added = unique.map(newStore);
  putStores(watchlistId, added);
  const named = ({
    name,
    address,
    lat,
    lon,
  }: StoreIdentity): MergedStore["of"] => ({
    name,
    address: address ?? null,
    lat,
    lon,
  });
  return {
    added,
    duplicates: duplicates.length,
    merged: duplicates
      .slice(0, MERGED_STORES_MAX)
      .map(({ index, row, of }) => ({
        index,
        ...named(row),
        of: named(of),
      })),
  };
}

export function removeStores(
  watchlistId: string,
  storeIds: readonly string[],
): void {
  editableHead(watchlistId);
  for (const storeId of storeIds) scans.cancel({ watchlistId, storeId });
  deleteStores(watchlistId, storeIds);
}

function checkedArea(polygon: BoundaryGeometry): number {
  const problem = outlineProblem(polygon);
  if (problem) throw appError("OUTLINE_INVALID", problem);
  return geometryAreaSqm(polygon);
}

/** Earlier outlines, oldest end first; an unchanged one keeps its date. */
function periodsOf(
  store: Store,
  periods: NonNullable<StorePatch["boundaryPeriods"]>,
  now: string,
): BoundaryPeriod[] {
  return periods
    .map((period) => {
      const same = store.boundaryPeriods?.find(
        (p) =>
          p.until === period.until &&
          JSON.stringify(p.polygon) === JSON.stringify(period.polygon),
      );
      if (same) return same;
      const { polygon } = period;
      const areaSqm = checkedArea(polygon);
      if (lotEstimated(store) && isSameArea(store.lot!, { polygon, areaSqm }))
        throw notDrawn();
      return { ...period, areaSqm, createdAt: now };
    })
    .sort((a, b) => a.until.localeCompare(b.until));
}

type Area = Pick<LotOutline, "polygon" | "areaSqm">;

/** The same ground but for rounding, whichever corner it starts from. */
function isSameArea(a: Area, b: Area): boolean {
  return (
    Math.abs(a.areaSqm - b.areaSqm) < 1 &&
    a.areaSqm - overlapSqm(a.polygon, b.polygon) < 1
  );
}

/** An estimated area has too much ground for the capacity of a lot. */
const notDrawn = (): Error =>
  appError("LOT_NOT_DRAWN", "An estimated area is not a lot; draw the lot.");

function lotOf(
  store: Store,
  patch: StorePatch,
  moved: boolean,
  now: string,
): LotOutline | undefined {
  if (patch.lot) {
    const { polygon } = patch.lot;
    const areaSqm = checkedArea(polygon);
    if (lotEstimated(store) && isSameArea(store.lot!, { polygon, areaSqm }))
      throw notDrawn();
    return {
      polygon,
      areaSqm,
      source: "manual",
      date: now.slice(0, 10),
      needsCheck: false,
    };
  }
  if (patch.lot === null) return undefined;
  // An outline nobody confirmed was proposed for the old position.
  if (moved && store.lot?.needsCheck) return undefined;
  if (!store.lot || !patch.lotConfirmed) return store.lot;
  if (lotEstimated(store)) throw notDrawn();
  return { ...store.lot, needsCheck: false };
}

/** Applies a change to a store; see `StorePatch` for what null means. */
export function patchStore(store: Store, patch: StorePatch): Store {
  const now = new Date().toISOString();
  const next = { ...store, ...patch } as Record<string, unknown>;
  delete next.lotConfirmed;
  for (const key of ["address", "postcode", "notes", "ownLot"])
    if (next[key] === null) delete next[key];
  const moved = hasMoved(store, patch);
  if (moved) delete next.openedOn;
  if (moved || patch.lot) delete next.lotLookup;
  return {
    ...(next as unknown as Store),
    lot: lotOf(store, patch, moved, now),
    boundaryPeriods: patch.boundaryPeriods
      ? periodsOf(store, patch.boundaryPeriods, now)
      : store.boundaryPeriods,
  };
}

function hasMoved(store: Store, patch: StorePatch): boolean {
  return (
    haversineM(
      store.lat,
      store.lon,
      patch.lat ?? store.lat,
      patch.lon ?? store.lon,
    ) > ANCHOR_MOVE_M
  );
}

export function updateStore(ref: StoreRef, patch: StorePatch): Store {
  const store = requireStore(ref);
  const next = patchStore(store, patch);
  if (patch.lot && next.lot)
    next.lot = withCountedSpaces(
      next.lot,
      keptSurroundings(next.lat, next.lon),
    );
  if (hasMoved(store, patch)) {
    // Its images show another place.
    scans.cancel(ref);
    clearSeries(ref);
  }
  putStores(ref.watchlistId, [next]);
  return readStore(ref.watchlistId, ref.storeId)!;
}

/**
 * What is mapped beats an estimate, and the full data the tiles. An estimate
 * made without the map gives way to one that was made with it.
 */
function knows(lot: LotOutline): number {
  const reason = estimateReasonOf({ lot });
  if (reason) return reason === "not-mapped" ? 1 : 0;
  return lot.detail ? 2 : 3;
}

/** Stores an outline a job proposes, unless there is a better one by now. */
export function proposeOutline(
  ref: StoreRef,
  outline: LotOutline,
): Store | null {
  const store = readStore(ref.watchlistId, ref.storeId);
  if (!store || (store.lot && !store.lot.needsCheck)) return null;
  if (store.lot && knows(outline) < knows(store.lot)) return null;
  const next = { ...store, lot: outline, lotLookup: undefined };
  putStores(ref.watchlistId, [next]);
  return readStore(ref.watchlistId, ref.storeId);
}

/** Keeps that there is no outline to propose; null: the store has one. */
export function noteNoLot(ref: StoreRef, date: string): Store | null {
  const store = readStore(ref.watchlistId, ref.storeId);
  if (!store || store.lot) return null;
  putStores(ref.watchlistId, [{ ...store, lotLookup: { date, found: false } }]);
  return readStore(ref.watchlistId, ref.storeId);
}
