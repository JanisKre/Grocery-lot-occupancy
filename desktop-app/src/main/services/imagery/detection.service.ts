import sharp from "sharp";
import { DETECTION_CONFIDENCE } from "@shared/constants";
import type { VehicleModelManifest } from "@shared/model-manifest";
import { sweepThresholds } from "@shared/threshold-sweep";
import { InferencePool } from "./detection/inference-pool";
import {
  isReleaseModel,
  resolveModel,
  type ResolvedModel,
} from "./detection/model-files";
import {
  boxCorners,
  mosaicMetersPerPixel,
  nmsOptionsFor,
  nmsSweep,
  planCrops,
  resampleFactor,
  windowStride,
  type SweepCandidate,
} from "./detection/yolo";
import type { AerialCapture } from "./tiles.service";

/**
 * Counts vehicles on an aerial image with the installed ONNX model. The
 * model is described by the manifest next to it (@shared/model-manifest), so
 * a retrained model needs no code change. Without a model nothing is
 * counted; there is no estimate in its place.
 */

/** A vehicle found on an image, before the outline and the roof mask. */
export interface DetectedVehicle {
  lon: number;
  lat: number;
  score: number;
  /** Thresholds of the sweep it is kept at (`keptAtIndex`). */
  kept: number[];
  corners: [number, number][];
}

/** One image counted at every sweep threshold, from one model run. */
export interface DetectionSweep {
  /** Ascending. */
  thresholds: number[];
  /** The study's fixed threshold; one of `thresholds`. */
  standard: number;
  vehicles: DetectedVehicle[];
}

export interface VehicleDetector {
  /** Name and checksum: what its counts are labelled with. */
  readonly modelId: string;
  warmUp(): Promise<void>;
  dispose(): void;
  sweep(image: AerialCapture, signal?: AbortSignal): Promise<DetectionSweep>;
}

/** Brings the mosaic to the model's training resolution (see resampleFactor). */
async function resampleRgba(
  image: AerialCapture,
  factor: number,
): Promise<{ rgba: Uint8Array; width: number; height: number }> {
  const { rgba, width, height } = image;
  if (factor === 1) return { rgba, width, height };
  const newW = Math.max(1, Math.round(width * factor));
  const newH = Math.max(1, Math.round(height * factor));
  const buf = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .resize(newW, newH, {
      fit: "fill",
      kernel: factor > 1 ? "cubic" : "lanczos3",
    })
    .raw()
    .toBuffer();
  return { rgba: new Uint8Array(buf), width: newW, height: newH };
}

/** Copies a window out of the mosaic into a dense buffer. */
function extractCrop(
  rgba: Uint8Array,
  width: number,
  crop: { cropX: number; cropY: number; w: number; h: number },
): Uint8ClampedArray {
  const { cropX, cropY, w, h } = crop;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const from = ((cropY + row) * width + cropX) * 4;
    out.set(rgba.subarray(from, from + w * 4), row * w * 4);
  }
  return out;
}

/**
 * YOLO detector (axis-aligned or oriented boxes, per manifest): resamples the
 * mosaic to the model's training resolution, cuts it into overlapping
 * full-size windows, spreads them over the pool and merges the vehicles seen
 * twice with hard NMS.
 */
export class OnnxYoloDetector implements VehicleDetector {
  readonly modelId: string;
  private readonly manifest: VehicleModelManifest;
  private readonly pool: InferencePool;

  constructor({ path, manifest }: ResolvedModel) {
    this.manifest = manifest;
    this.modelId = manifest.sha256
      ? `${manifest.name}@${manifest.sha256.slice(0, 12)}`
      : manifest.name;
    this.pool = new InferencePool(path, manifest);
  }

  warmUp(): Promise<void> {
    return this.pool.warmUp();
  }

  dispose(): void {
    this.pool.dispose();
  }

  async sweep(
    image: AerialCapture,
    signal?: AbortSignal,
  ): Promise<DetectionSweep> {
    const { manifest, pool } = this;
    const standard = manifest.defaultConfidence ?? DETECTION_CONFIDENCE;
    const thresholds = sweepThresholds(standard);
    const sourceMpp = mosaicMetersPerPixel(image);
    const { rgba, width, height } = await resampleRgba(
      image,
      resampleFactor(sourceMpp, manifest.gsdM),
    );
    const metersPerPixel = (sourceMpp * image.width) / width;
    const window = manifest.imgsz;
    const crops = planCrops(
      width,
      height,
      window,
      windowStride(window, metersPerPixel),
    );
    // Each worker takes its share one window at a time and copies it only
    // when its turn comes: a large lot holds one crop per worker.
    const shares = await Promise.all(
      Array.from({ length: pool.size }, async (_, worker) => {
        const found: SweepCandidate[] = [];
        for (let i = worker; i < crops.length; i += pool.size) {
          signal?.throwIfAborted();
          const crop = crops[i];
          const seen = await pool.run(worker, {
            pixels: extractCrop(rgba, width, crop),
            width: crop.w,
            height: crop.h,
            metersPerPixel,
            thresholds,
          });
          for (const c of seen)
            found.push({ ...c, cx: c.cx + crop.cropX, cy: c.cy + crop.cropY });
        }
        return found;
      }),
    );
    // Overlapping windows see the same vehicle twice; merged in mosaic
    // pixels (normalized coordinates would distort rotated boxes).
    const vehicles = nmsSweep(shares.flat(), nmsOptionsFor(manifest.task));
    const toLonLat = (x: number, y: number): [number, number] => [
      image.originLon + (x / width) * image.lonSpan,
      image.originLat - (y / height) * image.latSpan,
    ];
    return {
      thresholds,
      standard,
      vehicles: vehicles.map((c) => {
        const [lon, lat] = toLonLat(c.cx, c.cy);
        return {
          lon,
          lat,
          score: c.score,
          kept: c.kept,
          corners: boxCorners(c).map(([x, y]) => toLonLat(x, y)),
        };
      }),
    };
  }
}

let detector: VehicleDetector | null = null;

/** Without a model it looks again each time: one may be put there meanwhile. */
function getDetector(): VehicleDetector | null {
  if (!detector) {
    const model = resolveModel(true);
    if (model) detector = new OnnxYoloDetector(model);
  }
  return detector;
}

/**
 * Starts the inference processes in the background, so the first scan of a
 * session does not wait for them. A failure only means the scan starts them.
 */
export function warmUpDetector(): void {
  getDetector()
    ?.warmUp()
    .catch((error: unknown) => {
      console.warn("Detector warm-up failed:", error);
    });
}

/** Looks for the model again on the next call (after a download). */
export function resetDetector(): void {
  detector?.dispose();
  detector = null;
}

/**
 * The detector counts are made with; null without one. Read from the
 * detector in use, not from the files: a model installed while running
 * would otherwise label counts it did not make. A count made with another
 * model is not comparable and is offered for a recount.
 */
export function activeModelId(): string | null {
  return getDetector()?.modelId ?? null;
}

/** The installed model for the settings page. */
export function installedModel(): {
  name: string;
  isReleaseModel: boolean;
} | null {
  const manifest = resolveModel()?.manifest;
  return manifest
    ? {
        name: `${manifest.name} ${manifest.version}`,
        isReleaseModel: isReleaseModel(manifest),
      }
    : null;
}

/** Whether counts of `modelId` come from the app's own release model. */
export function isCustomDetector(): boolean {
  const manifest = resolveModel()?.manifest;
  return manifest != null && !isReleaseModel(manifest);
}

export async function sweepVehicles(
  image: AerialCapture,
  signal?: AbortSignal,
): Promise<DetectionSweep> {
  const active = getDetector();
  if (!active) throw new Error("No vehicle detection model is installed.");
  return active.sweep(image, signal);
}
