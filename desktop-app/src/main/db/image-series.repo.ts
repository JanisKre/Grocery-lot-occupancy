import { z } from "zod";
import {
  SceneReviewSchema,
  SceneSchema,
  reviewIsEmpty,
  type Scene,
  type SceneReview,
} from "@shared/image-series";
import type { StoreRef } from "@shared/ipc-schema";
import { getDb, safeJson } from "./database";

/**
 * The image series of each store (shared/image-series.ts): a header row per
 * store and one row per archived image with the vehicles found on it
 * (services/image-series/box-codec.ts). Rows go with their store.
 */

export interface SeriesHeader {
  /** The point the images were found and captured around. */
  lat: number;
  lon: number;
  /** When the archive was last looked up; null: images added one by one. */
  discoveredAt: string | null;
}

const refKey = (ref: StoreRef): string => `${ref.watchlistId}\n${ref.storeId}`;
const revisions = new Map<string, number>();
const reviewed = (ref: StoreRef): void => {
  revisions.set(refKey(ref), seriesRevision(ref) + 1);
};
const changed = (ref: StoreRef): void => {
  reviewed(ref);
  getDb()
    .prepare("DELETE FROM lot_counts WHERE watchlist_id = ? AND store_id = ?")
    .run(ref.watchlistId, ref.storeId);
};

/** Changes with every write to the store's images or reviews. */
export function seriesRevision(ref: StoreRef): number {
  return revisions.get(refKey(ref)) ?? 0;
}

export function readSeriesHeader(ref: StoreRef): SeriesHeader | null {
  const row = getDb()
    .prepare(
      `SELECT lat, lon, discovered_at AS discoveredAt FROM image_series
        WHERE watchlist_id = ? AND store_id = ?`,
    )
    .get(ref.watchlistId, ref.storeId) as SeriesHeader | undefined;
  return row ?? null;
}

export function writeSeriesHeader(ref: StoreRef, header: SeriesHeader): void {
  getDb()
    .prepare(
      `INSERT INTO image_series (watchlist_id, store_id, lat, lon, discovered_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (watchlist_id, store_id) DO UPDATE SET
         lat = excluded.lat, lon = excluded.lon,
         discovered_at = excluded.discovered_at`,
    )
    .run(
      ref.watchlistId,
      ref.storeId,
      header.lat,
      header.lon,
      header.discoveredAt,
    );
}

/** The store's images without their vehicles; unreadable rows are skipped. */
export function listScenes(ref: StoreRef): Scene[] {
  const rows = getDb()
    .prepare("SELECT data FROM scenes WHERE watchlist_id = ? AND store_id = ?")
    .all(ref.watchlistId, ref.storeId) as Array<{ data: string }>;
  return rows.flatMap((row) => {
    const parsed = SceneSchema.safeParse(safeJson(row.data));
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * Adds the images a lookup found. One already stored keeps its status and
 * counts; only its description (dates, version) is refreshed.
 */
export function addFoundScenes(ref: StoreRef, scenes: readonly Scene[]): void {
  const db = getDb();
  const existing = new Map(listScenes(ref).map((s) => [s.key, s]));
  const put = db.prepare(
    `INSERT INTO scenes (watchlist_id, store_id, scene_key, data, vehicles)
     VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT (watchlist_id, store_id, scene_key)
       DO UPDATE SET data = excluded.data`,
  );
  db.transaction(() => {
    for (const scene of scenes) {
      const stored = existing.get(scene.key);
      const row = stored ? { ...stored, image: scene.image } : scene;
      put.run(ref.watchlistId, ref.storeId, scene.key, JSON.stringify(row));
    }
  })();
  changed(ref);
}

/** Stores the outcome of one image's scan, with its vehicles when counted. */
export function saveScannedScene(
  ref: StoreRef,
  scene: Scene,
  vehicles: Buffer | null,
): void {
  getDb()
    .prepare(
      `INSERT INTO scenes (watchlist_id, store_id, scene_key, data, vehicles)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (watchlist_id, store_id, scene_key)
         DO UPDATE SET data = excluded.data, vehicles = excluded.vehicles`,
    )
    .run(
      ref.watchlistId,
      ref.storeId,
      scene.key,
      JSON.stringify(scene),
      vehicles,
    );
  changed(ref);
}

/** The packed vehicles of a store's counted images, by scene key. */
export function sceneVehicles(ref: StoreRef): Map<string, Buffer> {
  const rows = getDb()
    .prepare(
      `SELECT scene_key, vehicles FROM scenes
        WHERE watchlist_id = ? AND store_id = ? AND vehicles IS NOT NULL`,
    )
    .all(ref.watchlistId, ref.storeId) as Array<{
    scene_key: string;
    vehicles: Buffer;
  }>;
  return new Map(rows.map((r) => [r.scene_key, r.vehicles]));
}

/** Millions of numbers in a large watchlist: Zod's own array is too slow. */
const Counts = z.custom<number[]>(
  (value) =>
    Array.isArray(value) && value.every((n) => Number.isInteger(n) && n >= 0),
);
const LotCountsSchema = z.record(
  z.string(),
  z.object({
    counts: Counts,
    edgeLow: Counts.optional(),
    edgeHigh: Counts.optional(),
    edgeM: z.number().optional(),
  }),
);
/** By scene key: the counts on the lot; an image without any is missing. */
export type LotCounts = z.infer<typeof LotCountsSchema>;

/** The counts stored for this outline; null: there are none (any more). */
export function readLotCounts(
  ref: StoreRef,
  outline: string,
): LotCounts | null {
  const row = getDb()
    .prepare(
      `SELECT data FROM lot_counts
        WHERE watchlist_id = ? AND store_id = ? AND outline = ?`,
    )
    .get(ref.watchlistId, ref.storeId, outline) as { data: string } | undefined;
  return row
    ? (LotCountsSchema.safeParse(safeJson(row.data)).data ?? null)
    : null;
}

export function writeLotCounts(
  ref: StoreRef,
  outline: string,
  counts: LotCounts,
): void {
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO lot_counts (watchlist_id, store_id, outline, data)
       VALUES (?, ?, ?, ?)`,
    )
    .run(ref.watchlistId, ref.storeId, outline, JSON.stringify(counts));
}

/** Drops the store's images (it moved: other images apply). */
export function clearSeries(ref: StoreRef): void {
  const db = getDb();
  db.transaction(() => {
    for (const table of ["image_series", "scenes", "scene_reviews"]) {
      db.prepare(
        `DELETE FROM ${table} WHERE watchlist_id = ? AND store_id = ?`,
      ).run(ref.watchlistId, ref.storeId);
    }
  })();
  changed(ref);
}

/** The stores of a watchlist that have at least one image. */
export function storesWithImages(watchlistId: string): Set<string> {
  const rows = getDb()
    .prepare(
      "SELECT DISTINCT store_id AS id FROM scenes WHERE watchlist_id = ?",
    )
    .all(watchlistId) as Array<{ id: string }>;
  return new Set(rows.map((row) => row.id));
}

/** The user's reviews of the store's images, by scene key. */
export function listSceneReviews(ref: StoreRef): Map<string, SceneReview> {
  const rows = getDb()
    .prepare(
      `SELECT scene_key, data FROM scene_reviews
        WHERE watchlist_id = ? AND store_id = ?`,
    )
    .all(ref.watchlistId, ref.storeId) as Array<{
    scene_key: string;
    data: string;
  }>;
  const reviews = new Map<string, SceneReview>();
  for (const row of rows) {
    const parsed = SceneReviewSchema.safeParse(safeJson(row.data));
    if (parsed.success) reviews.set(row.scene_key, parsed.data);
  }
  return reviews;
}

/** Stores a review of one image; null or an empty one deletes it. */
export function writeSceneReview(
  ref: StoreRef,
  key: string,
  review: SceneReview | null,
): void {
  const db = getDb();
  reviewed(ref);
  if (!review || reviewIsEmpty(review)) {
    db.prepare(
      `DELETE FROM scene_reviews
        WHERE watchlist_id = ? AND store_id = ? AND scene_key = ?`,
    ).run(ref.watchlistId, ref.storeId, key);
    return;
  }
  db.prepare(
    `INSERT INTO scene_reviews (watchlist_id, store_id, scene_key, data)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (watchlist_id, store_id, scene_key)
       DO UPDATE SET data = excluded.data`,
  ).run(ref.watchlistId, ref.storeId, key, JSON.stringify(review));
}
