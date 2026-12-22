import { createHash } from "node:crypto";
import {
  edgeMarginM,
  outlineFor,
  type Scene,
  type SceneBoxes,
  type SeriesScene,
} from "@shared/image-series";
import { markAbsence } from "@shared/analysis/presence";
import type { StoreRef } from "@shared/ipc-schema";
import type { Store } from "@shared/types";
import {
  listSceneReviews,
  listScenes,
  readLotCounts,
  sceneVehicles,
  seriesRevision,
  writeLotCounts,
  type LotCounts,
} from "../../db/image-series.repo";
import { decodeVehicles, type StoredVehicles } from "./box-codec";
import { deriveOnLot, deriveWithEdge } from "./derive";
import { isStale, storeRadiusM } from "./scan.service";

/**
 * Reading the image series: each counted image's vehicles on the lot,
 * derived once from the stored detections for the outline of its period
 * (derive.ts) and kept until the outline or the images change. Nothing here runs the detector.
 */

type LotStore = Pick<
  Store,
  "id" | "lat" | "lon" | "lot" | "boundaryPeriods" | "ticker" | "openedOn"
>;

/** Series kept derived: the chain views read every store of a watchlist. */
const DERIVED_MAX = 20_000;
const derived = new Map<string, { version: string; scenes: SeriesScene[] }>();

/** A store's images, newest capture first, with their counts on the lot. */
export function readSeries(
  watchlistId: string,
  store: LotStore,
  modelId: string | null,
): SeriesScene[] {
  const ref: StoreRef = { watchlistId, storeId: store.id };
  const key = `${watchlistId}\n${store.id}`;
  const version = JSON.stringify([
    seriesRevision(ref),
    modelId,
    store.lat,
    store.lon,
    store.lot?.polygon,
    store.boundaryPeriods,
    store.ticker,
    store.openedOn,
  ]);
  const held = derived.get(key);
  if (held?.version === version) return held.scenes;
  const scenes = deriveSeries(ref, store, modelId);
  if (derived.size >= DERIVED_MAX) derived.delete(derived.keys().next().value!);
  derived.set(key, { version, scenes });
  return scenes;
}

function decode(scene: Scene, blob: Buffer | undefined): StoredVehicles | null {
  if (!blob || scene.status !== "done" || !scene.thresholds?.length)
    return null;
  try {
    return decodeVehicles(blob);
  } catch (error) {
    console.error(`Stored vehicles of ${scene.key} unreadable:`, error);
    return null;
  }
}

/** Newest capture first; undated images by their version date. */
function byCapture(a: Scene, b: Scene): number {
  const at = (s: Scene): string =>
    s.image.capturedAt ?? s.image.wayback?.publishedAt ?? "";
  return at(b).localeCompare(at(a));
}

/** Rises when `derive.ts` counts differently: stored counts are then void. */
const DERIVE_VERSION = 1;

/** The images' counts on the lot, from the database or from their vehicles. */
function lotCounts(
  ref: StoreRef,
  store: LotStore,
  scenes: readonly Scene[],
): LotCounts {
  const outline = createHash("sha256")
    .update(
      JSON.stringify([
        DERIVE_VERSION,
        store.lot?.polygon,
        store.boundaryPeriods,
      ]),
    )
    .digest("hex");
  const held = readLotCounts(ref, outline);
  if (held) return held;
  const blobs = sceneVehicles(ref);
  const counts: LotCounts = {};
  for (const scene of scenes) {
    const stored = decode(scene, blobs.get(scene.key));
    if (!stored) continue;
    const { polygon } = outlineFor(
      scene.image.capturedAt,
      store.lot,
      store.boundaryPeriods,
    );
    const n = scene.thresholds?.length ?? 0;
    const edgeM = edgeMarginM(scene.image);
    if (!polygon) {
      counts[scene.key] = { counts: deriveOnLot(stored, n, null).counts };
      continue;
    }
    const lot = deriveWithEdge(stored, n, polygon, edgeM);
    counts[scene.key] = {
      counts: lot.counts,
      edgeLow: lot.edge.low,
      edgeHigh: lot.edge.high,
      edgeM,
    };
  }
  // A store that is gone by now has no row to hang them on.
  if (blobs.size > 0) writeLotCounts(ref, outline, counts);
  return counts;
}

function deriveSeries(
  ref: StoreRef,
  store: LotStore,
  modelId: string | null,
): SeriesScene[] {
  const scenes = listScenes(ref);
  if (scenes.length === 0) return [];
  const radiusM = storeRadiusM(store);
  const counts = lotCounts(ref, store, scenes);
  const reviews = listSceneReviews(ref);
  const series = markDuplicates(
    scenes.sort(byCapture).map((scene): SeriesScene => {
      const { outline } = outlineFor(
        scene.image.capturedAt,
        store.lot,
        store.boundaryPeriods,
      );
      const review = reviews.get(scene.key);
      return {
        ...scene,
        outline,
        ...counts[scene.key],
        ...(isStale(scene, modelId, radiusM) ? { stale: true } : {}),
        ...(review ? { review } : {}),
      };
    }),
  );
  return markAbsence(store, series);
}

/** Fewest detections for two images to be called the same picture. */
const DUPLICATE_MIN_CANDIDATES = 5;

/**
 * Marks an image that repeats another: the same number of detections in the
 * capture and the same count on the lot at every threshold. Esri publishes
 * one picture under two dates now and then (docs/image-series.md, "What
 * limits a count"); counting it twice would weight it double. Scenes are
 * newest first, so the older listing is the one marked.
 */
export function markDuplicates(scenes: SeriesScene[]): SeriesScene[] {
  const seen = new Map<string, string>();
  return scenes.map((scene) => {
    if (!scene.counts || (scene.candidates ?? 0) < DUPLICATE_MIN_CANDIDATES)
      return scene;
    const signature = `${scene.candidates}|${scene.thresholds?.join(",")}|${scene.counts.join(",")}`;
    const first = seen.get(signature);
    if (first) return { ...scene, duplicateOf: first };
    seen.set(signature, scene.key);
    return scene;
  });
}

/** One image's vehicles on the lot at every threshold, for the map. */
export function readSceneBoxes(
  watchlistId: string,
  store: LotStore,
  key: string,
): SceneBoxes | null {
  const ref: StoreRef = { watchlistId, storeId: store.id };
  const scene = listScenes(ref).find((s) => s.key === key);
  if (!scene?.thresholds || scene.standard == null) return null;
  const stored = decode(scene, sceneVehicles(ref).get(key));
  if (!stored) return null;
  const { polygon } = outlineFor(
    scene.image.capturedAt,
    store.lot,
    store.boundaryPeriods,
  );
  const lot = deriveOnLot(stored, scene.thresholds.length, polygon);
  return {
    key,
    thresholds: scene.thresholds,
    threshold: scene.standard,
    counts: lot.counts,
    image: scene.image,
    boxes: stored.vehicles.flatMap(({ corners, ...v }, i) => {
      const kept = lot.kept[i];
      return kept
        ? [
            {
              x: 0,
              y: 0,
              w: 0,
              h: 0,
              score: v.score,
              lon: v.lon,
              lat: v.lat,
              ...(corners?.length === 4 ? { corners } : {}),
              kept,
            },
          ]
        : [];
    }),
  };
}
