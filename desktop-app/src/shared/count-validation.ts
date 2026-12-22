import { z } from "zod";
import {
  SOURCE_CLASSES,
  sceneBandAt,
  sceneCountAt,
  sourceClassOf,
  type SeriesScene,
} from "./image-series";

/**
 * Validation of the detector's counts against counts by hand
 * (docs/image-series.md, "Validation"). The truth is the user's hand
 * count of an image (`review.handCount`): the vehicles on the lot inside the
 * outline valid at the capture date, the same population the detector
 * counts. Nothing here changes a figure; it only says how far the counts can
 * be trusted per class of image.
 */

/** One hand-counted image with the detector's own count beside it. */
export const ValidationSampleSchema = z.object({
  storeId: z.string(),
  key: z.string(),
  source: z.enum(SOURCE_CLASSES),
  resolutionM: z.number().nullable(),
  /** Detector count at the study's fixed threshold. */
  detector: z.number(),
  /** The user's hand count. */
  truth: z.number(),
  /** The detector's band at that threshold, where it has one. */
  band: z.object({ low: z.number(), high: z.number() }).nullable(),
});
export type ValidationSample = z.infer<typeof ValidationSampleSchema>;

/**
 * The samples of one store: images counted by hand and by the current
 * detector. Excluded images are no sample (the user said the count does
 * not describe the lot); stale counts are skipped (another model).
 */
export function validationSamples(
  storeId: string,
  scenes: readonly SeriesScene[],
): ValidationSample[] {
  return scenes.flatMap((scene): ValidationSample[] => {
    const truth = scene.review?.handCount;
    const source = sourceClassOf(scene.image);
    const detector = sceneCountAt(scene);
    if (
      truth == null ||
      detector == null ||
      source == null ||
      scene.review?.excluded ||
      scene.status !== "done" ||
      scene.stale
    ) {
      return [];
    }
    return [
      {
        storeId,
        key: scene.key,
        source,
        resolutionM: scene.image.resolutionM,
        detector,
        truth,
        band: sceneBandAt(scene),
      },
    ];
  });
}

/** Stores a class needs before its result counts. */
export const VALIDATION_MIN_STORES = 12;
/** Largest relative bias a class may have to enter the figures. */
export const VALIDATION_MAX_BIAS = 0.1;
/** Share of images a class must count within 20 % of the truth. */
export const VALIDATION_MIN_WITHIN = 0.8;
/** "Within" means within this share of the hand count. */
export const VALIDATION_TOLERANCE = 0.2;

export type ValidationVerdict = "fewStores" | "passes" | "fails";

export interface ValidationStats {
  images: number;
  stores: number;
  /** Σ(detector − truth) / Σ truth; null when the truth sums to 0. */
  bias: number | null;
  /** Mean |detector − truth| in vehicles. */
  meanAbsError: number;
  /** Share of images counted within 20 % of the hand count. */
  within: number;
  /** Share of images with a band whose band holds the hand count. */
  bandHolds: number | null;
  verdict: ValidationVerdict;
}

function within(sample: ValidationSample): boolean {
  const error = Math.abs(sample.detector - sample.truth);
  return sample.truth === 0
    ? sample.detector === 0
    : error <= VALIDATION_TOLERANCE * sample.truth;
}

/** Bias, error and the gate of one group of samples; null when empty. */
export function validationStats(
  samples: readonly ValidationSample[],
): ValidationStats | null {
  if (samples.length === 0) return null;
  const truthSum = samples.reduce((s, x) => s + x.truth, 0);
  const errorSum = samples.reduce((s, x) => s + (x.detector - x.truth), 0);
  const banded = samples.filter((x) => x.band != null);
  const bias = truthSum > 0 ? errorSum / truthSum : null;
  const share = samples.filter(within).length / samples.length;
  const stores = new Set(samples.map((x) => x.storeId)).size;
  const verdict: ValidationVerdict =
    stores < VALIDATION_MIN_STORES
      ? "fewStores"
      : bias != null &&
          Math.abs(bias) <= VALIDATION_MAX_BIAS &&
          share >= VALIDATION_MIN_WITHIN
        ? "passes"
        : "fails";
  return {
    images: samples.length,
    stores,
    bias,
    meanAbsError:
      samples.reduce((s, x) => s + Math.abs(x.detector - x.truth), 0) /
      samples.length,
    within: share,
    bandHolds:
      banded.length > 0
        ? banded.filter(
            (x) => x.band!.low <= x.truth && x.truth <= x.band!.high,
          ).length / banded.length
        : null,
    verdict,
  };
}

/** Statistics per value of `keyOf`, in the order of `keys`; empty ones left out. */
export function validationBy<K extends string>(
  samples: readonly ValidationSample[],
  keys: readonly K[],
  keyOf: (sample: ValidationSample) => K,
): Array<{ key: K; stats: ValidationStats }> {
  return keys.flatMap((key) => {
    const stats = validationStats(samples.filter((x) => keyOf(x) === key));
    return stats ? [{ key, stats }] : [];
  });
}
