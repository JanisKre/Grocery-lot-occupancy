import { SceneQualitySchema } from "./scene-quality";
import { z } from "zod";
import { SOURCE_CLASSES, type SourceClass } from "./imagery-class";
import {
  ImageryCandidateSchema,
  isPilotOnly,
  type ImageryCandidate,
} from "./imagery-sources";
import { sweepIndex } from "./threshold-sweep";
// Not from "./types": its analysis module imports this one.
import { VehicleSweepBoxSchema } from "./types/detection";
import { IsoDaySchema, type BoundaryGeometry } from "./types/geometry";
import { IdSchema, type BoundaryPeriod, type LotOutline } from "./types/store";

/**
 * The image series of a store: every archived image of its lot, each counted
 * once by the detector, with all vehicles it found kept per image. Counts
 * at a threshold, inside an outline and with roofs masked are derived from
 * the stored vehicles, so a threshold or outline change needs no detector
 * run. Which of these counts enter a quarterly figure is decided in
 * `analysis/admissibility.ts`. Methodology: docs/image-series.md.
 */

/** How a scene's scan ended. `queued`: found, not counted yet. */
export const SCENE_STATUSES = ["queued", "done", "failed"] as const;
export type SceneStatus = (typeof SCENE_STATUSES)[number];

/** Longest scene key: capture date and provider family. */
export const SCENE_KEY_MAX = 200;
export const SceneKeySchema = z.string().min(1).max(SCENE_KEY_MAX);

/** One captured image of the lot, as stored (without its vehicles). */
export const SceneSchema = z.object({
  /** Scene identity (`sceneKey`): one row per capture, not per version. */
  key: SceneKeySchema,
  /** The image as the tile sources capture it. */
  image: ImageryCandidateSchema,
  status: z.enum(SCENE_STATUSES),
  /** Why the last scan of this image failed, for the logs and a retry. */
  error: z.string().max(500).optional(),
  /** When the image was counted. */
  scannedAt: z.string().optional(),
  /** Detector that counted it (name, version); another one makes it stale. */
  model: z.string().max(200).optional(),
  /** Half side of the capture around the store, metres. */
  radiusM: z.number().positive().optional(),
  /** Zoom the capture was made at (below the image's own: tiles failed). */
  captureZoom: z.number().int().optional(),
  /** Share of tiles that loaded. */
  tileCoverage: z.number().min(0).max(1).optional(),
  /**
   * Building footprints the roof mask used (source line); null: none were
   * at hand, so the count is not masked.
   */
  roofMask: z.string().max(200).nullable().optional(),
  /**
   * With `roofMask` null: the map answered and has no building there. Absent:
   * it did not answer, or an earlier version counted the image. The next
   * analysis then fetches the buildings and applies them to the vehicles
   * stored; the detector does not run again.
   */
  noBuildings: z.literal(true).optional(),
  /** Vehicles the detector found anywhere in the capture, lowest threshold. */
  candidates: z.number().int().nonnegative().optional(),
  /** Thresholds the image was counted at, ascending. */
  thresholds: z.array(z.number().min(0).max(1)).max(256).optional(),
  /** The study's fixed threshold; one of `thresholds`. */
  standard: z.number().min(0).max(1).optional(),
  /**
   * What the pixels say about snow, cloud and shadow; absent for images
   * counted before this was measured.
   */
  quality: SceneQualitySchema.optional(),
});
export type Scene = z.infer<typeof SceneSchema>;

/** Which outline a scene is counted inside. */
export const SceneOutlineSchema = z.object({
  /**
   * `period`: an outline drawn for older images; `current`: today's;
   * `estimated`: today's, an area nobody has confirmed (`LotOutline.source`).
   */
  kind: z.enum(["current", "period", "estimated", "none"]),
  /** For `period`: the outline applies to images taken before this day. */
  until: IsoDaySchema.optional(),
  /**
   * Area of the outline; the capacity of the lot follows from it. Absent for
   * an estimated one, so that nobody computes a fill rate.
   */
  areaSqm: z.number().positive().optional(),
});
export type SceneOutline = z.infer<typeof SceneOutlineSchema>;

/**
 * Why the user took an image out of the figures: the capture shows
 * another place or a shifted lot, clouds or shadows hide the cars, snow
 * lies on the lot, the lot is a building site, the detector miscounted
 * it, the store was not open yet or had closed for good, or another reason
 * in the note. The two about the store also leave out every older or every
 * newer image (analysis/presence.ts).
 */
export const SCENE_EXCLUSION_REASONS = [
  "not-the-lot",
  "obstructed",
  "snow",
  "construction",
  "miscounted",
  "not-open-yet",
  "closed-down",
  "other",
] as const;
export type SceneExclusionReason = (typeof SCENE_EXCLUSION_REASONS)[number];

/**
 * The user's review of one image, kept apart from the scan, so it survives
 * a recount: the image left out of the figures with a reason, or a count
 * made by hand. A hand count never replaces the detector's in a quarterly
 * figure (that would mix two instruments); it measures the detector's error
 * (count-validation.ts).
 */
export const SceneReviewSchema = z.object({
  excluded: z.enum(SCENE_EXCLUSION_REASONS).optional(),
  /** Vehicles counted by hand on the lot in this image. */
  handCount: z.number().int().min(0).max(100_000).optional(),
  /**
   * The store was there: a near-empty lot is what the image shows, and it
   * enters the figures (`store-maybe-absent` no longer applies).
   */
  storePresent: z.literal(true).optional(),
  note: z.string().max(500).optional(),
  reviewedAt: z.string().max(40),
});
export type SceneReview = z.infer<typeof SceneReviewSchema>;

/** Whether a review says nothing (an empty one is deleted). */
export function reviewIsEmpty(review: Partial<SceneReview>): boolean {
  return (
    review.excluded == null &&
    review.handCount == null &&
    review.storePresent == null
  );
}

/** Why an image may show no store, or a new one (analysis/presence.ts). */
export const ABSENCE_REASONS = [
  /** Near-empty at the start or end of the series; nobody has looked yet. */
  "store-maybe-absent",
  /** Before the opening or after the closing the user or the map states. */
  "store-absent",
  /** Within 13 months after the opening date on the map. */
  "new-store",
] as const;

const Counts = z.array(z.number().int().nonnegative()).max(256);

/** A scene with its counts, as the renderer reads the series. */
export const SeriesSceneSchema = SceneSchema.extend({
  /** Count on the lot at each of `thresholds` (absent: not counted). */
  counts: Counts.optional(),
  /**
   * Counts with the outline shrunk and grown by `edgeM` (the image's
   * stated positional accuracy): vehicles that a shift of the image by its
   * accuracy could move out of or into the lot. Per threshold, like
   * `counts`; absent without an outline.
   */
  edgeLow: Counts.optional(),
  edgeHigh: Counts.optional(),
  /** The edge margin used, metres. */
  edgeM: z.number().nonnegative().optional(),
  /**
   * Another listed image this one repeats (same vehicles at every
   * threshold): Esri published one picture under two dates. Counted once.
   */
  duplicateOf: SceneKeySchema.optional(),
  outline: SceneOutlineSchema.optional(),
  /** Counted with another detector, or on a capture too small for the lot. */
  stale: z.boolean().optional(),
  absence: z.enum(ABSENCE_REASONS).optional(),
  review: SceneReviewSchema.optional(),
});
export type SeriesScene = z.infer<typeof SeriesSceneSchema>;

/** States of a running or finished scan of one store. */
export const SCAN_STATES = [
  "discovering",
  "scanning",
  "done",
  "cancelled",
  "failed",
] as const;
export type ScanState = (typeof SCAN_STATES)[number];

/** Progress of a scan, pushed to the renderer on every step. */
export const ScanProgressSchema = z.object({
  watchlistId: IdSchema,
  storeId: IdSchema,
  state: z.enum(SCAN_STATES),
  /** Images counted in this run, and how many it set out to count. */
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** The image being counted now. */
  current: SceneKeySchema.optional(),
  /** Why the run stopped (state `failed`): a code, then English detail. */
  error: z.string().max(500).optional(),
});
export type ScanProgress = z.infer<typeof ScanProgressSchema>;

/** A store's series with its scan state. */
export const ImageSeriesSchema = z.object({
  /** Newest capture first. */
  scenes: z.array(SeriesSceneSchema),
  /** When the images were last looked up; null: never. */
  discoveredAt: z.string().nullable(),
  /**
   * The fiscal quarter ends of the store's chain, for `imageExclusion`: an
   * image outside of these quarters enters no figure.
   */
  quarterEnds: z.array(IsoDaySchema).optional(),
  /** The scan of this store, while it runs or as it ended in this app run. */
  scan: ScanProgressSchema.nullable(),
});
export type ImageSeries = z.infer<typeof ImageSeriesSchema>;

/** The vehicles of one scene, per threshold, for the map. */
export const SceneBoxesSchema = z.object({
  key: SceneKeySchema,
  thresholds: z.array(z.number().min(0).max(1)).min(1).max(256),
  /** The study's fixed threshold. */
  threshold: z.number().min(0).max(1),
  boxes: z.array(VehicleSweepBoxSchema),
  counts: Counts,
  image: ImageryCandidateSchema,
});
export type SceneBoxes = z.infer<typeof SceneBoxesSchema>;

/**
 * Codes that start the error of a refused scan, so the renderer can say in
 * the UI language why nothing was counted ("CODE: English detail").
 */
export const SCAN_NEEDS_MODEL = "SCAN_NEEDS_MODEL";
export const SCAN_NO_IMAGES = "SCAN_NO_IMAGES";
export const SCAN_BUSY = "SCAN_BUSY";

// --- Counts at a threshold ---------------------------------------------------

/**
 * The detector's count at `threshold` (the nearest swept one; null: the
 * study's fixed threshold), or null when the scene is not counted.
 */
export function sceneCountAt(
  scene: Pick<SeriesScene, "counts" | "thresholds" | "standard">,
  threshold: number | null = null,
): number | null {
  const { counts, thresholds } = scene;
  if (!counts || !thresholds || counts.length !== thresholds.length)
    return null;
  const wanted = threshold ?? scene.standard;
  if (wanted == null) return null;
  return counts[sweepIndex(thresholds, wanted)] ?? null;
}

/** Threshold step either side of the shown one for the band. */
export const BAND_THRESHOLD_DELTA = 0.1;

/**
 * The range a scene's count could plausibly take: from the count at the
 * threshold 0.10 higher inside the shrunk outline, to the count at the
 * threshold 0.10 lower inside the grown outline. It says how much of the
 * count rests on borderline detections and vehicles at the lot edge; it
 * is not a statistical confidence interval.
 */
export function sceneBandAt(
  scene: Pick<
    SeriesScene,
    "counts" | "thresholds" | "standard" | "edgeLow" | "edgeHigh"
  >,
  threshold: number | null = null,
): { low: number; high: number } | null {
  const { counts, thresholds } = scene;
  if (!counts || !thresholds || counts.length !== thresholds.length)
    return null;
  const wanted = threshold ?? scene.standard;
  if (wanted == null) return null;
  const lows = scene.edgeLow?.length === counts.length ? scene.edgeLow : counts;
  const highs =
    scene.edgeHigh?.length === counts.length ? scene.edgeHigh : counts;
  const low = lows[sweepIndex(thresholds, wanted + BAND_THRESHOLD_DELTA)];
  const high = highs[sweepIndex(thresholds, wanted - BAND_THRESHOLD_DELTA)];
  const count = counts[sweepIndex(thresholds, wanted)];
  return { low: Math.min(low, count), high: Math.max(high, count) };
}

// --- Scene identity ----------------------------------------------------------

const SATELLITE_FAMILIES = new Set(["maxar", "airbus"]);
/**
 * Microsoft: every one of the 293 images of it in the study's survey of the
 * archive names the sensor "UC-G", an UltraCam, which is an aerial camera
 * (research/imagery_density/data/scenes.csv).
 */
const ORTHOPHOTO_FAMILIES = new Set([
  "naip",
  "aerial-vendor",
  "survey",
  "microsoft",
]);

/**
 * Who flew or shot an image, coarsely: one satellite operator under its
 * changing names, or the named aerial source. Esri files one satellite pass
 * under several collection names ("Vivid", "Metro") and zooms; the same pass
 * must count once. The same rule as `family` in
 * research/imagery_density/measure_density.py.
 */
export function sceneFamily(image: ImageryCandidate): string {
  if (image.kind === "naip" || image.kind === "synthetic") return image.kind;
  if (image.kind === "custom" && !image.own?.vendor) return image.kind;
  const source = (image.own?.vendor ?? image.esri?.source ?? "").toLowerCase();
  if (/vantor|maxar|digitalglobe|worldview|geoeye|quickbird/.test(source))
    return "maxar";
  if (/airbus|pleiades|pléiades|spot/.test(source)) return "airbus";
  if (/usda|naip|fsa/.test(source)) return "naip";
  if (/vexcel|nearmap|eagleview|pictometry|hexagon|keystone/.test(source))
    return "aerial-vendor";
  if (/county|city of|state of|department|gis|ortho|usgs/.test(source))
    return "survey";
  const first = source
    .replace(/[^a-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)[0];
  return first || "unknown";
}

export { SOURCE_CLASSES, type SourceClass };

/**
 * Public bodies that publish aerial surveys, as Esri's metadata spells them.
 * All are in the density sample (research/imagery_density/data/scenes.csv);
 * their family is the first word of the name. None of them runs a satellite.
 */
const SURVEY_BODIES = [
  /\bvgin\b|^commonwealth of/, // Virginia Geographic Information Network
  /^new york state\b/,
  /\bigio\b/, // Indiana Geographic Information Office
  /\bsemcog\b/, // Southeast Michigan Council of Governments
  // Southeastern Wisconsin Regional Planning Commission, in three spellings
  /\bsewrpc\b|\bswrpc\b|^se wisc reg planning/,
  /\bvcgi\b/, // Vermont Center for Geographic Information
  /\bnc cgia\b/, // North Carolina's geographic information center
  /^fdor\b/, // Florida Department of Revenue
  /^maine geolibrary/,
  /^mo911serviceboard/, // Missouri 911 Service Board
  /^stl imagery consortium|^east-west gateway/, // St. Louis region
  /^dgco & lawrence|^lawrence_ks/, // Douglas County and Lawrence, Kansas
  /^fargo, north dakota/,
  /^la crosse co wi/, // La Crosse County, Wisconsin
];

/** "Orthos", "OrthoImagery2023"; not "orthorectified", said of satellites. */
const NAMED_ORTHOPHOTO = /ortho(?!rect)/;

/**
 * Orthophoto (from a plane) or satellite scene. A change over time is only
 * ever formed inside one class, because the detector's error differs. Null
 * when the source does not say which of them it is; the resolution is no
 * evidence, both come at 0.3 m.
 */
export function sourceClassOf(image: ImageryCandidate): SourceClass | null {
  if (image.own) return image.own.sourceClass;
  const family = sceneFamily(image);
  if (family === "synthetic" || SATELLITE_FAMILIES.has(family))
    return "satellite";
  if (ORTHOPHOTO_FAMILIES.has(family)) return "orthophoto";
  const { source, description, collection } = image.esri ?? {};
  const body = (source ?? "").toLowerCase();
  return SURVEY_BODIES.some((name) => name.test(body)) ||
    NAMED_ORTHOPHOTO.test(`${description} ${collection}`.toLowerCase())
    ? "orthophoto"
    : null;
}

/**
 * The identity of a captured image: its capture date and family. Two
 * versions or zooms that show the same capture share it; an undated image
 * is only itself (its version and zoom).
 */
export function sceneKey(image: ImageryCandidate): string {
  if (image.capturedAt) return `${image.capturedAt}|${sceneFamily(image)}`;
  if (image.wayback) return `release:${image.wayback.release}:z${image.zoom}`;
  return `id:${image.id}`;
}

/** An image whose terms allow counting and publishing the counts. */
function isCleared(image: ImageryCandidate): boolean {
  return !isPilotOnly(image) && image.own?.countingAllowed !== false;
}

/**
 * Whether `a` is the better copy of one capture: one with clear terms unless
 * it is coarser, then the finer one, then the larger zoom.
 */
export function betterCopy(a: ImageryCandidate, b: ImageryCandidate): boolean {
  const ra = a.resolutionM ?? Infinity;
  const rb = b.resolutionM ?? Infinity;
  if (isCleared(a) !== isCleared(b)) return isCleared(a) ? ra <= rb : ra < rb;
  if (ra !== rb) return ra < rb;
  return a.zoom > b.zoom;
}

/**
 * Whether two images show one NAIP flight under two dates. The survey flies a
 * place at most once a year; Esri's copy may carry another day than the USGS
 * catalogue, which states the day of the single image.
 */
export function isSameNaipFlight(
  a: ImageryCandidate,
  b: ImageryCandidate,
): boolean {
  return (
    (a.kind === "naip") !== (b.kind === "naip") &&
    sceneFamily(a) === "naip" &&
    sceneFamily(b) === "naip" &&
    a.capturedAt != null &&
    a.capturedAt.slice(0, 4) === b.capturedAt?.slice(0, 4)
  );
}

/**
 * One image per capture (`sceneKey`), the best copy, in input order.
 * Its `publishedAt` is the earliest of the versions that show the same copy
 * (same resolution): from then on the counted image was public.
 */
export function distinctScenes(
  candidates: readonly ImageryCandidate[],
): ImageryCandidate[] {
  const byKey = new Map<string, ImageryCandidate>();
  for (const c of candidates) {
    const key = sceneKey(c);
    const held = byKey.get(key);
    if (!held || betterCopy(c, held)) byKey.set(key, c);
  }
  const kept = new Set(byKey.values());
  for (const a of byKey.values())
    for (const b of byKey.values())
      if (isSameNaipFlight(a, b) && betterCopy(a, b)) kept.delete(b);
  return candidates
    .filter((c) => kept.has(c))
    .map((c) => {
      const published = candidates
        .filter(
          (o) =>
            o.publishedAt != null &&
            o.resolutionM === c.resolutionM &&
            sceneKey(o) === sceneKey(c),
        )
        .map((o) => o.publishedAt!)
        .sort()[0];
      return published && published !== c.publishedAt
        ? { ...c, publishedAt: published }
        : c;
    });
}

// --- Date precision and positional accuracy ----------------------------------

/** How exact a capture date is. */
export type CapturePrecision = "day" | "month" | "year";

/**
 * How exact an image's capture date is. Orthophotos in Esri's archive often
 * carry a nominal date: the first of a month (the flight season) or of the
 * year. Satellite passes give the day, and so do the USGS catalogue and the
 * user for an own image. Null without a date.
 */
export function capturePrecision(
  image: ImageryCandidate,
): CapturePrecision | null {
  const date = image.capturedAt;
  if (!date) return null;
  if (image.kind === "naip" || image.own) return "day";
  if (sourceClassOf(image) === "satellite") return "day";
  if (date.slice(5, 10) === "01-01") return "year";
  if (date.slice(8, 10) === "01") return "month";
  return "day";
}

/** Edge margin without a stated accuracy, and its bounds (metres). */
export const EDGE_MARGIN_DEFAULT_M = 3;
export const EDGE_MARGIN_MIN_M = 1;
export const EDGE_MARGIN_MAX_M = 10;
/** Esri files an unknown accuracy as a large sentinel (99999). */
const ACCURACY_UNKNOWN_ABOVE_M = 100;

/** The image's stated positional accuracy in metres, or null. */
export function statedAccuracyM(image: ImageryCandidate): number | null {
  const accuracy = image.esri?.accuracyM;
  return accuracy != null && accuracy > 0 && accuracy < ACCURACY_UNKNOWN_ABOVE_M
    ? accuracy
    : null;
}

/**
 * How far a vehicle near the outline may lie on the wrong side of it: the
 * image's stated positional accuracy, within 1–10 m (3 m without one).
 * Replaces co-registering the images: a shift of the image by its accuracy
 * moves vehicles within this margin in or out of the lot.
 */
export function edgeMarginM(image: ImageryCandidate): number {
  const accuracy = statedAccuracyM(image) ?? EDGE_MARGIN_DEFAULT_M;
  return Math.min(EDGE_MARGIN_MAX_M, Math.max(EDGE_MARGIN_MIN_M, accuracy));
}

// --- Outlines over time --------------------------------------------------------

/**
 * The outline an image is counted inside: the earliest period whose end
 * lies after the capture date, else today's. An undated image uses today's.
 */
export function outlineFor(
  capturedAt: string | null,
  current:
    Pick<LotOutline, "polygon" | "areaSqm" | "source"> | null | undefined,
  periods: readonly BoundaryPeriod[] = [],
): { polygon: BoundaryGeometry | null; outline: SceneOutline } {
  if (capturedAt) {
    const day = capturedAt.slice(0, 10);
    const period = [...periods]
      .sort((a, b) => a.until.localeCompare(b.until))
      .find((p) => day < p.until);
    if (period) {
      return {
        polygon: period.polygon,
        outline: {
          kind: "period",
          until: period.until,
          areaSqm: period.areaSqm,
        },
      };
    }
  }
  if (!current) return { polygon: null, outline: { kind: "none" } };
  const { polygon, areaSqm, source } = current;
  return {
    polygon,
    outline:
      source === "estimated"
        ? { kind: "estimated" }
        : { kind: "current", areaSqm },
  };
}

/** Identifies the outline in a comparison over time: both legs need the same. */
export function outlineId(outline: SceneOutline): string {
  return outline.kind === "period" ? `until:${outline.until}` : outline.kind;
}
