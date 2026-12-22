import {
  StoreSchema,
  type Store,
  type Watchlist,
  type WatchlistSummary,
} from "@shared/types";
import { getDb, safeJson } from "./database";

/**
 * Watchlists and their stores. The synthetic example is a row without
 * stores: they are built in memory (services/watchlists).
 */

export type WatchlistHead = Omit<Watchlist, "stores">;

interface Row {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  synthetic: number;
}

const HEAD_COLUMNS =
  "id, name, created_at AS createdAt, updated_at AS updatedAt, synthetic";

const headOf = (row: Row): WatchlistHead => ({
  id: row.id,
  name: row.name,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  synthetic: row.synthetic === 1,
});

/** Last changed first. */
export function listWatchlistRows(): WatchlistSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT ${HEAD_COLUMNS},
              (SELECT COUNT(*) FROM stores s WHERE s.watchlist_id = w.id) AS stores
         FROM watchlists w ORDER BY updated_at DESC, id`,
    )
    .all() as Array<Row & { stores: number }>;
  return rows.map((row) => ({ ...headOf(row), stores: row.stores }));
}

export function readWatchlistHead(id: string): WatchlistHead | null {
  const row = getDb()
    .prepare(`SELECT ${HEAD_COLUMNS} FROM watchlists WHERE id = ?`)
    .get(id) as Row | undefined;
  return row ? headOf(row) : null;
}

export function insertWatchlist(
  head: WatchlistHead,
  stores: readonly Store[],
): void {
  const db = getDb();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO watchlists (id, name, created_at, updated_at, synthetic)
       VALUES (@id, @name, @createdAt, @updatedAt, @synthetic)`,
    ).run({ ...head, synthetic: head.synthetic ? 1 : 0 });
    putStores(head.id, stores);
  })();
}

export function renameWatchlistRow(id: string, name: string): void {
  getDb()
    .prepare("UPDATE watchlists SET name = ?, updated_at = ? WHERE id = ?")
    .run(name, new Date().toISOString(), id);
}

/** Also deletes its stores, image series and reviews (foreign keys). */
export function deleteWatchlistRow(id: string): void {
  getDb().prepare("DELETE FROM watchlists WHERE id = ?").run(id);
}

/** In the order they were added; unreadable rows are skipped. */
export function readStores(watchlistId: string): Store[] {
  const rows = getDb()
    .prepare("SELECT data FROM stores WHERE watchlist_id = ? ORDER BY rowid")
    .all(watchlistId) as Array<{ data: string }>;
  return rows.flatMap((row) => parseStore(row.data) ?? []);
}

export function readStore(watchlistId: string, storeId: string): Store | null {
  const row = getDb()
    .prepare("SELECT data FROM stores WHERE watchlist_id = ? AND id = ?")
    .get(watchlistId, storeId) as { data: string } | undefined;
  return row ? parseStore(row.data) : null;
}

/** The stores whose outline is built from one of the parking areas. */
export function storesWithParking(
  watchlistId: string,
  areas: readonly string[],
): Store[] {
  // A look for the text first: reading every store takes too long in a job
  // over thousands of them.
  const named = getDb().prepare(
    "SELECT data FROM stores WHERE watchlist_id = ? AND instr(data, ?) > 0",
  );
  const found = new Map<string, Store>();
  for (const area of areas)
    for (const { data } of named.all(
      watchlistId,
      JSON.stringify(area),
    ) as Array<{
      data: string;
    }>) {
      const store = parseStore(data);
      if (store?.lot?.osm?.includes(area)) found.set(store.id, store);
    }
  return [...found.values()];
}

function parseStore(data: string): Store | null {
  const parsed = StoreSchema.safeParse(safeJson(data));
  return parsed.success ? parsed.data : null;
}

/** Adds stores or replaces those with the same id. */
export function putStores(watchlistId: string, stores: readonly Store[]): void {
  const db = getDb();
  const put = db.prepare(
    `INSERT INTO stores (watchlist_id, id, data) VALUES (?, ?, ?)
     ON CONFLICT (watchlist_id, id) DO UPDATE SET data = excluded.data`,
  );
  db.transaction(() => {
    for (const store of stores)
      put.run(watchlistId, store.id, JSON.stringify(store));
    touch(watchlistId);
  })();
}

export function deleteStores(
  watchlistId: string,
  storeIds: readonly string[],
): void {
  const db = getDb();
  const remove = db.prepare(
    "DELETE FROM stores WHERE watchlist_id = ? AND id = ?",
  );
  db.transaction(() => {
    for (const id of storeIds) remove.run(watchlistId, id);
    touch(watchlistId);
  })();
}

function touch(watchlistId: string): void {
  getDb()
    .prepare("UPDATE watchlists SET updated_at = ? WHERE id = ?")
    .run(new Date().toISOString(), watchlistId);
}
