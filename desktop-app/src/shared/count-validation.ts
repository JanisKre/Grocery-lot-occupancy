import { z } from "zod";
import { capacityOf } from "./analysis/fill";
import {
  SOURCE_CLASSES,
  sceneBandAt,
  sceneCountAt,
  sourceClassOf,
  type SeriesScene,
} from "./image-series";
import { isPilotOnly } from "./imagery-sources";
import type { Store } from "./types";

/**
 * Validation of the detector's counts against counts by hand
 * (docs/image-series.md, "Validation"). The truth is the user's hand
 * count of an image (`review.handCount`): the vehicles on the lot inside the
 * outline valid at the capture date, the same population the detector
 * counts. Nothing here changes a figure; it only says how far the counts can
 * be trusted per class of image.
 */

/** Thresholds training/us_report.py can choose from: 0.20 to 0.80. */
export const VALIDATION_THRESHOLDS = Array.from(
  { length: 13 },
  (_, i) => (20 + 5 * i) / 100,
);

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
  /** Capture day; null when the source states none. */
  capturedAt: z.string().nullable(),
  /** Parking spaces of the outline it was counted in; null: no area. */
  capacity: z.number().nullable(),
  /** Detector, version and the study's threshold. */
  model: z.string().nullable(),
  threshold: z.number().nullable(),
  /** The detector's count at each of `VALIDATION_THRESHOLDS`. */
  counts: z.array(z.number().nullable()),
  /** The image may only be used for a pilot (docs/wayback-archive.md). */
  pilotOnly: z.boolean(),
});
export type ValidationSample = z.infer<typeof ValidationSampleSchema>;

/** The count at exactly this threshold; null where it was not swept. */
function sweptCount(scene: SeriesScene, threshold: number): number | null {
  return scene.thresholds?.some((t) => Math.abs(t - threshold) < 1e-6)
    ? sceneCountAt(scene, threshold)
    : null;
}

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
        capturedAt: scene.image.capturedAt?.slice(0, 10) ?? null,
        capacity: scene.outline?.areaSqm
          ? capacityOf(scene.outline.areaSqm)
          : null,
        model: scene.model ?? null,
        threshold: scene.standard ?? null,
        counts: VALIDATION_THRESHOLDS.map((t) => sweptCount(scene, t)),
        pilotOnly: isPilotOnly(scene.image),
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

/**
 * The samples as a table for training/us_report.py (check V1 of the
 * specification). Stores appear by their OpenStreetMap id, chain and state,
 * never by name or address.
 */
export function validationCsv(
  samples: readonly ValidationSample[],
  stores: ReadonlyMap<string, Pick<Store, "osm" | "ticker" | "state">>,
): string {
  const header = [
    "store",
    "osm",
    "ticker",
    "state",
    "captured_at",
    "source",
    "resolution_m",
    "capacity",
    "hand_count",
    "detector",
    "threshold",
    "pilot_only",
    ...VALIDATION_THRESHOLDS.map((t) => `count_${t.toFixed(2)}`),
  ];
  const rows = samples.map((s) => {
    const store = stores.get(s.storeId);
    return [
      s.storeId,
      store?.osm,
      store?.ticker,
      store?.state,
      s.capturedAt,
      s.source,
      s.resolutionM,
      s.capacity?.toFixed(1),
      s.truth,
      s.model,
      s.threshold,
      s.pilotOnly ? "yes" : "no",
      ...s.counts,
    ];
  });
  return [header, ...rows]
    .map((row) => row.map((v) => csvCell(v ?? "")).join(",") + "\n")
    .join("");
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Share of images whose hand count the range of a count is built to hold. */
export const COUNT_RANGE_COVERAGE = 0.9;

/**
 * How far a single count of one class of image can be from the truth,
 * learned from the hand counts alone (split conformal prediction): the
 * relative error |hand count − detector| / detector that
 * `COUNT_RANGE_COVERAGE` of hand-counted images stay within. It rests on
 * the hand-counted images being like the others of their class; it is no
 * figure of the study and enters none.
 */
export interface CountRange {
  /** Largest relative error of the covered share, e.g. 0.18 for ±18 %. */
  relative: number;
  images: number;
  stores: number;
}

/** A detector count of 0 is scored as if it were 1 vehicle. */
const scoreOf = (sample: ValidationSample): number =>
  Math.abs(sample.truth - sample.detector) / Math.max(sample.detector, 1);

/**
 * The range of one group of samples; null below `VALIDATION_MIN_STORES`
 * stores or with too few images for the coverage (9 at 90 %).
 */
export function countRange(
  samples: readonly ValidationSample[],
): CountRange | null {
  const stores = new Set(samples.map((x) => x.storeId)).size;
  const n = samples.length;
  // The finite-sample rank: the smallest k with k / (n + 1) >= coverage.
  const rank = Math.ceil((n + 1) * COUNT_RANGE_COVERAGE - 1e-9);
  if (stores < VALIDATION_MIN_STORES || rank > n) return null;
  const scores = samples.map(scoreOf).sort((a, b) => a - b);
  return { relative: scores[rank - 1], images: n, stores };
}

/** The vehicles a count stands for under a range, as whole vehicles. */
export function countWithin(
  count: number,
  range: CountRange,
): { low: number; high: number } {
  const half = range.relative * Math.max(count, 1);
  return {
    low: Math.max(0, Math.floor(count - half)),
    high: Math.ceil(count + half),
  };
}
