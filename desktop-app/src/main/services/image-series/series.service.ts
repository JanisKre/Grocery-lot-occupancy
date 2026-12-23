import { createHash } from "node:crypto";
import {
  betterCopy,
  edgeMarginM,
  isSameNaipFlight,
  outlineFor,
  sceneKey,
  type Scene,
  type SceneBoxes,
  type SeriesScene,
} from "@shared/image-series";
import { markAbsence } from "@shared/analysis/presence";
import { ownEntryOf, ownImageCandidate } from "@shared/imagery-own";
import type { StoreRef } from "@shared/ipc-schema";
import type { Settings, Store } from "@shared/types";
import { databaseVersion } from "../../db/database";
import {
  listSceneReviews,
  listScenes,
  readLotCounts,
  sceneVehicles,
  seriesRevision,
  writeLotCounts,
  type LotCounts,
} from "../../db/image-series.repo";
import { getSettings } from "../core/settings.service";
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
  const dated = datedImagery();
  const version = JSON.stringify([
    seriesRevision(ref),
    modelId,
    store.lat,
    store.lon,
    store.lot?.polygon,
    store.boundaryPeriods,
    store.ticker,
    store.openedOn,
    dated,
  ]);
  const held = derived.get(key);
  if (held?.version === version) return held.scenes;
  const scenes = deriveSeries(ref, store, modelId, dated);
  if (derived.size >= DERIVED_MAX) derived.delete(derived.keys().next().value!);
  derived.set(key, { version, scenes });
  return scenes;
}

/** The settings, read again only after a write: a pass reads every store. */
let settingsRead: { version: string; dated: Settings["datedImagery"] } | null =
  null;
function datedImagery(): Settings["datedImagery"] {
  const version = JSON.stringify(databaseVersion());
  if (settingsRead?.version !== version)
    settingsRead = { version, dated: getSettings().datedImagery };
  return settingsRead.dated;
}

/**
 * An own dated image as the settings describe it today. One whose entry was
 * removed (or entered anew with another day) leaves the series; its count
 * stays stored and returns with the entry. One that may not be counted any
 * more is shown without its count.
 */
function asStatedNow(
  scene: Scene,
  { lat }: LotStore,
  dated: Settings["datedImagery"],
): Scene[] {
  if (!scene.image.own) return [scene];
  const entry = ownEntryOf(scene.image, dated);
  if (!entry) return [];
  const image = { ...ownImageCandidate(entry, lat), zoom: scene.image.zoom };
  if (sceneKey(image) !== scene.key) return [];
  return entry.countingAllowed
    ? [{ ...scene, image }]
    : [{ key: scene.key, image, status: "queued" }];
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
  dated: Settings["datedImagery"],
): SeriesScene[] {
  const all = listScenes(ref);
  const scenes = all.flatMap((s) => asStatedNow(s, store, dated));
  if (scenes.length === 0) return [];
  const radiusM = storeRadiusM(store);
  // Of all images: the counts are kept, the settings may change back.
  const counts = lotCounts(ref, store, all);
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
        ...(scene.status === "done" ? counts[scene.key] : {}),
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
    // A flight the USGS dates otherwise than Esri; the better copy counts.
    const flight = scenes.find(
      (other) =>
        scene.counts != null &&
        other.counts != null &&
        isSameNaipFlight(scene.image, other.image) &&
        betterCopy(other.image, scene.image),
    );
    if (flight) return { ...scene, duplicateOf: flight.key };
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
  const scene = listScenes(ref)
    .flatMap((s) => asStatedNow(s, store, datedImagery()))
    .find((s) => s.key === key);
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
