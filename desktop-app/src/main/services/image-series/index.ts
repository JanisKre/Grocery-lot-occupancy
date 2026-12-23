import { quarterEndsOf } from "@shared/analysis/assemble";
import {
  validationSamples,
  type ValidationSample,
} from "@shared/count-validation";
import type { ImageSeries, SceneReview } from "@shared/image-series";
import type { StoreRef } from "@shared/ipc-schema";
import type { Store, Watchlist } from "@shared/types";
import { readSeriesHeader, writeSceneReview } from "../../db/image-series.repo";
import { activeModelId, sweepVehicles } from "../imagery/detection.service";
import { captureImage } from "../imagery/tiles.service";
import { hasNewSources, lotImages } from "../imagery/lot-images.service";
import { referenceData } from "../reference/firms";
import { osmSurroundings } from "../lots/osm-areas";
import { ScanQueue } from "./scan.service";
import { readSeries } from "./series.service";

/** The app's one scan queue, wired to the image sources, the tiles and the detector. */
export const scans = new ScanQueue({
  discover: async (lat, lon, radiusM) =>
    (await lotImages(lat, lon, { radiusM })).candidates,
  modelId: activeModelId,
  surroundings: osmSurroundings,
  capture: captureImage,
  sweep: sweepVehicles,
});

/** A store's series with its scan state. */
export function imageSeries(watchlistId: string, store: Store): ImageSeries {
  const ref = { watchlistId, storeId: store.id };
  return {
    scenes: readSeries(watchlistId, store, activeModelId()),
    discoveredAt: readSeriesHeader(ref)?.discoveredAt ?? null,
    quarterEnds: [...quarterEndsOf(referenceData(), store)],
    scan: scans.progress(ref),
  };
}

/** Whether every source the app has now was asked for the store's images. */
export function imagesLookedUp(ref: StoreRef): boolean {
  const at = readSeriesHeader(ref)?.discoveredAt;
  return at != null && !hasNewSources(at);
}

/** Every hand count of a watchlist; the example has none. */
export function handCountSamples({
  id,
  stores,
}: Watchlist): ValidationSample[] {
  const modelId = activeModelId();
  return stores.flatMap((store) =>
    validationSamples(store.id, readSeries(id, store, modelId)),
  );
}

export function reviewScene(
  watchlistId: string,
  storeId: string,
  key: string,
  review: Omit<SceneReview, "reviewedAt"> | null,
): void {
  writeSceneReview(
    { watchlistId, storeId },
    key,
    review && { ...review, reviewedAt: new Date().toISOString() },
  );
}

export { readSceneBoxes, readSeries } from "./series.service";
