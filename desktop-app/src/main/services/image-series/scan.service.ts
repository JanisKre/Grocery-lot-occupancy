import { measureSceneQuality } from "@shared/scene-quality";
import { lacksBuildings } from "@shared/analysis/admissibility";
import { appError } from "@shared/errors";
import { haversineM } from "@shared/geo";
import {
  betterCopy,
  distinctScenes,
  SCAN_BUSY,
  SCAN_NEEDS_MODEL,
  SCAN_NO_IMAGES,
  sceneKey,
  type Scene,
  type ScanProgress,
} from "@shared/image-series";
import { ownEntryOf } from "@shared/imagery-own";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { StoreRef } from "@shared/ipc-schema";
import type { Store } from "@shared/types";
import {
  addFoundScenes,
  clearSeries,
  listScenes,
  readSeriesHeader,
  saveScannedScene,
  sceneVehicles,
  writeSeriesHeader,
} from "../../db/image-series.repo";
import { getSettings } from "../core/settings.service";
import { untilAborted } from "../core/abort";
import type { DetectionSweep } from "../imagery/detection.service";
import {
  maskingRoofs,
  roofAssignments,
  ROOF_MASK_SOURCE,
} from "../imagery/detection/roof-mask";
import {
  captureRadiusM,
  MAX_REACH_M,
  type AerialCapture,
} from "../imagery/tiles.service";
import type { OsmSurroundings } from "../lots/osm-areas";
import {
  decodeVehicles,
  encodeVehicles,
  type StoredVehicle,
  type StoredVehicles,
} from "./box-codec";

/**
 * Scans of the image series: every archived image of a lot is captured,
 * counted once at every sweep threshold, and stored with all vehicles the
 * detector found before the outline and the roof mask (box-codec.ts). Each
 * image is stored when it is done, so a cancel, a failure or quitting the
 * app keeps what was counted; the next scan counts only what is missing or
 * stale. One store is scanned at a time, others wait in line.
 */

/** What a scan needs from the rest of the app; replaced in tests. */
export interface ScanDeps {
  /** Every dated image of a place that shows all of `radiusM` around it. */
  discover(
    lat: number,
    lon: number,
    radiusM: number,
  ): Promise<ImageryCandidate[]>;
  /** The detector in use; null without a model. */
  modelId(): string | null;
  /** Fails when OpenStreetMap does not answer. */
  surroundings(
    lat: number,
    lon: number,
    signal: AbortSignal,
  ): Promise<OsmSurroundings>;
  capture(
    image: ImageryCandidate,
    lat: number,
    lon: number,
    radiusM: number,
    signal: AbortSignal,
  ): Promise<AerialCapture>;
  sweep(image: AerialCapture, signal: AbortSignal): Promise<DetectionSweep>;
}

export interface ScanOptions {
  /** Only these images; default: all that are missing, failed or stale. */
  keys?: string[];
  /**
   * Images to add to the series first (the one the map shows). When every
   * image in `keys` is then known, the archive is not looked up again.
   */
  images?: ImageryCandidate[];
  /** Also count the images again that have a count. */
  redo?: boolean;
  /** No map server answered a moment ago: count without asking again. */
  withoutMap?: boolean;
}

/** The pixels' word on snow, cloud and shadow; nothing for an empty capture. */
function qualityOf(image: AerialCapture): Pick<Scene, "quality"> {
  const quality = measureSceneQuality(image.rgba, image.width, image.height);
  return quality ? { quality } : {};
}

/** A store moved beyond this (metres) has other images. */
export const ANCHOR_MOVE_M = 5;

/** The capture radius a store's outlines need. */
export function storeRadiusM(
  store: Pick<Store, "lat" | "lon" | "lot" | "boundaryPeriods">,
): number {
  return captureRadiusM(store.lat, store.lon, [
    ...(store.lot ? [store.lot.polygon] : []),
    ...(store.boundaryPeriods ?? []).map((p) => p.polygon),
  ]);
}

/**
 * Whether a counted image must be counted again: another detector, or a
 * capture too small for the outlines it is now counted with.
 */
export function isStale(
  scene: Pick<Scene, "status" | "model" | "radiusM">,
  modelId: string | null,
  radiusM: number,
): boolean {
  if (scene.status !== "done") return false;
  if (modelId != null && scene.model !== modelId) return true;
  return (scene.radiusM ?? 0) < radiusM;
}

/** The vehicles found on an image with the roof each of them stands on. */
export function storedVehiclesOf(
  vehicles: ReadonlyArray<Omit<StoredVehicle, "roof">>,
  around: OsmSurroundings | null,
): StoredVehicles {
  const { roofByPoint, areas } = roofAssignments(
    vehicles.map((v) => [v.lon, v.lat]),
    maskingRoofs(around?.buildings ?? []),
  );
  return {
    roofs: areas,
    vehicles: vehicles.map((v, i) => ({ ...v, roof: roofByPoint[i] })),
  };
}

/** What an image keeps about the buildings it was masked with. */
function maskOf(
  around: OsmSurroundings | null,
): Pick<Scene, "roofMask" | "noBuildings"> {
  if (around?.buildings.length) return { roofMask: ROOF_MASK_SOURCE };
  // Without a mapped building there is nothing to mask with, which is not
  // the same as a lot without roofs.
  return { roofMask: null, ...(around && { noBuildings: true as const }) };
}

/** Masks images counted while the map did not answer, without the detector. */
function applyBuildings(
  ref: StoreRef,
  scenes: readonly Scene[],
  around: OsmSurroundings,
): void {
  const blobs = sceneVehicles(ref);
  for (const scene of scenes) {
    try {
      const { vehicles } = decodeVehicles(blobs.get(scene.key)!);
      saveScannedScene(
        ref,
        { ...scene, ...maskOf(around) },
        encodeVehicles(storedVehiclesOf(vehicles, around)),
      );
    } catch (error) {
      // Its vehicles are lost: it is counted again.
      console.error(`Stored vehicles of ${scene.key} unreadable:`, error);
      saveScannedScene(ref, queued(scene.image), null);
    }
  }
}

interface Run {
  ref: StoreRef;
  store: Store;
  options: ScanOptions;
  progress: ScanProgress;
  /** The watchlist is being deleted: nobody is told any more. */
  removed: boolean;
  controller: AbortController;
  ended: Promise<ScanProgress>;
  end(progress: ScanProgress): void;
}

const same = (a: StoreRef, b: StoreRef): boolean =>
  a.watchlistId === b.watchlistId && a.storeId === b.storeId;
const keyOf = (ref: StoreRef): string => `${ref.watchlistId}\n${ref.storeId}`;

export class ScanQueue {
  private readonly queue: Run[] = [];
  private running: Run | null = null;
  /** The last state of each store's scan in this run of the app. */
  private readonly last = new Map<string, ScanProgress>();
  private readonly listeners = new Set<(progress: ScanProgress) => void>();

  constructor(private readonly deps: ScanDeps) {}

  onProgress(listener: (progress: ScanProgress) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The store's scan as it runs or last ended; null when none ran. */
  progress(ref: StoreRef): ScanProgress | null {
    return this.last.get(keyOf(ref)) ?? null;
  }

  /** Queues a scan; `ended` resolves with its last state. */
  start(
    watchlistId: string,
    store: Store,
    options: ScanOptions = {},
  ): { progress: ScanProgress; ended: Promise<ScanProgress> } {
    const ref = { watchlistId, storeId: store.id };
    if (this.deps.modelId() == null)
      throw appError(SCAN_NEEDS_MODEL, "no vehicle detection model");
    if (this.find(ref))
      throw appError(SCAN_BUSY, "this store is already being scanned");
    let end: Run["end"] = () => undefined;
    const ended = new Promise<ScanProgress>((resolve) => {
      end = resolve;
    });
    const run: Run = {
      ref,
      store,
      options,
      controller: new AbortController(),
      removed: false,
      progress: { ...ref, state: "discovering", done: 0, total: 0, failed: 0 },
      ended,
      end,
    };
    this.queue.push(run);
    this.update(run, {});
    void this.next();
    return { progress: run.progress, ended };
  }

  /** Stops the store's scan; what was counted stays. */
  cancel(ref: StoreRef): void {
    const run = this.find(ref);
    if (!run) return;
    run.controller.abort();
    if (run === this.running) return;
    this.queue.splice(this.queue.indexOf(run), 1);
    this.finish(run, { state: "cancelled" });
  }

  /** Stops every scan of a watchlist (it is being deleted). */
  cancelWatchlist(watchlistId: string): void {
    for (const run of [...this.queue, this.running])
      if (run?.ref.watchlistId === watchlistId) {
        run.removed = true;
        this.cancel(run.ref);
      }
  }

  private find(ref: StoreRef): Run | undefined {
    if (this.running && same(this.running.ref, ref)) return this.running;
    return this.queue.find((run) => same(run.ref, ref));
  }

  private update(run: Run, change: Partial<ScanProgress>): void {
    run.progress = { ...run.progress, ...change };
    if (run.removed) {
      this.last.delete(keyOf(run.ref));
      return;
    }
    this.last.set(keyOf(run.ref), run.progress);
    for (const listener of this.listeners) listener(run.progress);
  }

  private finish(run: Run, change: Partial<ScanProgress>): void {
    this.update(run, { current: undefined, ...change });
    run.end(run.progress);
  }

  private async next(): Promise<void> {
    if (this.running) return;
    const run = this.queue.shift();
    if (!run) return;
    this.running = run;
    let outcome: Partial<ScanProgress>;
    try {
      await this.scan(run);
      outcome = { state: "done" };
    } catch (error) {
      if (run.controller.signal.aborted) outcome = { state: "cancelled" };
      else {
        console.error("Image scan failed:", error);
        outcome = { state: "failed", error: messageOf(error) };
      }
    }
    this.running = null;
    this.finish(run, outcome);
    void this.next();
  }

  private async scan(run: Run): Promise<void> {
    const { ref, store, options } = run;
    const { lat, lon } = store;
    const { signal } = run.controller;
    const radiusM = storeRadiusM(store);
    if (radiusM > MAX_REACH_M)
      throw appError(
        "OUTLINE_INVALID",
        `the outline reaches more than ${MAX_REACH_M} m from the store`,
      );
    const header = readSeriesHeader(ref);
    if (header && haversineM(header.lat, header.lon, lat, lon) > ANCHOR_MOVE_M)
      clearSeries(ref);
    // Asked for now, while the archive is walked. Without an answer the images
    // are counted all the same and masked by a later scan.
    const surroundings: Promise<OsmSurroundings | null> = options.withoutMap
      ? Promise.resolve(null)
      : this.deps.surroundings(lat, lon, signal).catch(() => null);
    const unmasked = listScenes(ref).filter(lacksBuildings);
    if (unmasked.length > 0) {
      const around = await untilAborted(surroundings, signal);
      if (around) applyBuildings(ref, unmasked, around);
    }

    // Known images keep their description: the series' copy is the sharpest.
    const known = new Set(listScenes(ref).map((s) => s.key));
    addFoundScenes(
      ref,
      distinctScenes(options.images ?? [])
        .map(queued)
        .filter((scene) => !known.has(scene.key)),
    );
    for (const image of options.images ?? []) known.add(sceneKey(image));
    const lookup = !options.keys || options.keys.some((key) => !known.has(key));
    /** Better copies of images stored from another source, by scene key. */
    const replacing = new Map<string, ImageryCandidate>();
    if (lookup) {
      const found = distinctScenes(
        (
          await untilAborted(this.deps.discover(lat, lon, radiusM), signal)
        ).filter((image) => image.own?.countingAllowed !== false),
      );
      const stored = new Map(listScenes(ref).map((s) => [s.key, s.image]));
      const added = found.filter((image) => {
        const held = stored.get(sceneKey(image));
        // A count belongs to the picture it was made on: another source's
        // copy never takes over its place without being counted itself.
        if (!held || sourceOf(held) === sourceOf(image)) return true;
        if (isWithdrawn(held) || betterCopy(image, held))
          replacing.set(sceneKey(image), image);
        return false;
      });
      addFoundScenes(ref, added.map(queued));
    }
    writeSeriesHeader(ref, {
      lat,
      lon,
      discoveredAt: lookup
        ? new Date().toISOString()
        : (readSeriesHeader(ref)?.discoveredAt ?? null),
    });
    const scenes = listScenes(ref);
    if (scenes.length === 0)
      throw appError(SCAN_NO_IMAGES, "the archive has no image of this place");

    const modelId = this.deps.modelId();
    if (modelId == null)
      throw appError(SCAN_NEEDS_MODEL, "no vehicle detection model");
    const wanted = options.keys ? new Set(options.keys) : null;
    const due = scenes
      .map((s) => ({ ...s, image: replacing.get(s.key) ?? s.image }))
      .filter((s) =>
        wanted
          ? wanted.has(s.key)
          : options.redo ||
            s.status !== "done" ||
            replacing.has(s.key) ||
            isStale(s, modelId, radiusM),
      )
      .sort((a, b) =>
        (b.image.capturedAt ?? "").localeCompare(a.image.capturedAt ?? ""),
      );
    this.update(run, { state: "scanning", total: due.length });
    if (due.length === 0) return;

    const around = await untilAborted(surroundings, signal);
    for (const scene of due) {
      signal.throwIfAborted();
      this.update(run, { current: scene.key });
      let failed = 0;
      try {
        const image = await untilAborted(
          this.deps.capture(scene.image, lat, lon, radiusM, signal),
          signal,
        );
        if (image.validTileCount === 0)
          throw new Error("No tile of the image could be loaded");
        const sweep = await untilAborted(
          this.deps.sweep(image, signal),
          signal,
        );
        const stored = storedVehiclesOf(sweep.vehicles, around);
        signal.throwIfAborted();
        saveScannedScene(
          ref,
          {
            key: scene.key,
            image: scene.image,
            status: "done",
            scannedAt: new Date().toISOString(),
            model: modelId,
            radiusM,
            captureZoom: image.zoom,
            tileCoverage: image.validTileCount / image.tileCount,
            ...maskOf(around),
            candidates: stored.vehicles.length,
            thresholds: sweep.thresholds,
            standard: sweep.standard,
            ...qualityOf(image),
          },
          encodeVehicles(stored),
        );
      } catch (error) {
        signal.throwIfAborted();
        console.error(`Counting image ${scene.key} failed:`, error);
        failed = 1;
        // A recount that fails keeps the count it was to replace.
        if (scene.status !== "done")
          saveScannedScene(
            ref,
            {
              key: scene.key,
              image: scene.image,
              status: "failed",
              error: messageOf(error),
            },
            null,
          );
      }
      this.update(run, {
        done: run.progress.done + 1,
        failed: run.progress.failed + failed,
      });
    }
  }
}

/** An own image whose entry is gone or allows no counting any more. */
const isWithdrawn = (image: ImageryCandidate): boolean =>
  image.own != null &&
  !ownEntryOf(image, getSettings().datedImagery)?.countingAllowed;

/** Where an image's pixels come from; the versions of an archive are one. */
const sourceOf = (image: ImageryCandidate): string =>
  image.kind === "custom" ? image.id : image.kind;

const queued = (image: ImageryCandidate): Scene => ({
  key: sceneKey(image),
  image,
  status: "queued",
});

const messageOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, 500);
