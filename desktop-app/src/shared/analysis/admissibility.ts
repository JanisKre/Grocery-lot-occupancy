import {
  capturePrecision,
  sceneCountAt,
  sourceClassOf,
  type Scene,
  type SeriesScene,
} from "../image-series";
import type {
  EstimateReason,
  ExclusionReason,
  Store,
  StoreExclusion,
} from "../types";
import { capacityOf } from "./fill";
import { quarterIndex } from "./fiscal";
import { easter, lastWeekday, nthWeekday } from "./dates";

/**
 * Which counted images may enter a quarterly figure (research/
 * SPECIFICATION.md, section 4, "Measurement"). Written for the study; how an
 * image is drawn in the series does not depend on it.
 */

/** Coarsest resolution admitted, metres per pixel. */
export const ADMISSIBLE_RESOLUTION_M = 0.35;
/** Smallest share of tiles that must have loaded. */
export const ADMISSIBLE_TILE_COVERAGE = 0.95;

/** The one detector and threshold a panel is counted with. */
export interface Instrument {
  /** Null: whatever counted the images (the synthetic example). */
  detector: string | null;
  threshold: number | null;
}

/**
 * Chains whose stores are closed on Christmas Day. Walmart, Kroger and
 * Costco: research/validation/windows.py. The others: the list for 2025 at
 * https://www.cbsnews.com/news/open-christmas-day-2025 (read on 22 December
 * 2026), taken to hold for earlier years too. CVS, Walgreens and some
 * Albertsons stores open; of the rest nothing is known.
 */
const CLOSED_AT_CHRISTMAS = new Set([
  ...["WMT", "KR", "COST"],
  ...["BBY", "DG", "HD", "JCP", "KSS", "LOW", "M", "MIK", "TGT", "TJX", "WOOF"],
]);

/**
 * Whether the chain's stores are known to be closed on the day. The further
 * days of Walmart and Costco are in research/validation/windows.py.
 */
export function closedOn(ticker: string | null, day: string): boolean {
  if (!ticker) return false;
  const year = Number(day.slice(0, 4));
  if (day === `${year}-12-25`) return CLOSED_AT_CHRISTMAS.has(ticker);
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  if (ticker === "WMT") return year >= 2020 && day === thanksgiving;
  if (ticker !== "COST") return false;
  return [
    `${year}-01-01`,
    easter(year),
    lastWeekday(year, 5, 1),
    `${year}-07-04`,
    nthWeekday(year, 9, 1, 1),
    thanksgiving,
  ].includes(day);
}

/** The lot is only an estimated area: its vehicles are shown, nothing else. */
export function lotEstimated(store: Pick<Store, "lot">): boolean {
  return store.lot?.source === "estimated";
}

/** Why the area is only estimated; null: it is not. */
export function estimateReasonOf(
  store: Pick<Store, "lot">,
): EstimateReason | null {
  if (!lotEstimated(store)) return null;
  return store.lot!.estimateReason ?? "no-map-answer";
}

/** Counted while the map did not say which buildings stand there. */
export const lacksBuildings = (scene: Scene): boolean =>
  scene.status === "done" && scene.roofMask == null && !scene.noBuildings;

/**
 * Whether an analysis has to ask the map again before the store is finished.
 * A shared lot enters no figure, so nothing of it is missing.
 */
export function awaitsMap(
  store: Pick<Store, "lot" | "ownLot">,
  scenes: readonly Scene[],
): boolean {
  if (store.ownLot === false) return false;
  return (
    estimateReasonOf(store) === "no-map-answer" || scenes.some(lacksBuildings)
  );
}

/** Parking spaces of the store's lot; null: none is known. */
export function lotCapacity(store: Pick<Store, "lot">): number | null {
  return store.lot && !lotEstimated(store)
    ? capacityOf(store.lot.areaSqm)
    : null;
}

/**
 * The map gives a sign that the lot serves other shops too, and nobody has
 * said whether it does. The primary measure is made of own lots only, so
 * the store stays out until the question is answered or its own part drawn.
 * Of an estimated area the first question is whether it is the lot at all.
 */
export function lotUnanswered(store: Pick<Store, "ownLot" | "lot">): boolean {
  return (
    store.ownLot == null &&
    store.lot?.mayBeShared != null &&
    !lotEstimated(store)
  );
}

/**
 * The first reason why an image of `store` does not enter a quarterly
 * figure; null: it does. A hand count changes nothing here, and neither does
 * the threshold the map shows.
 *
 * `quarterEnds` are the chain's (`ReferenceData.periods`): empty where it has
 * no known fiscal calendar and so no figure at all; left out, quarters are not
 * looked at.
 */
export function imageExclusion(
  scene: SeriesScene,
  store: Pick<Store, "ownLot" | "ticker" | "lot">,
  instrument: Instrument = { detector: null, threshold: null },
  quarterEnds?: readonly string[],
): ExclusionReason | null {
  if (store.ownLot === false) return "shared-lot";
  if (lotEstimated(store)) return "lot-estimated";
  if (lotUnanswered(store)) return "lot-unanswered";
  if (scene.status !== "done" || sceneCountAt(scene) == null)
    return "not-counted";
  if (
    scene.stale ||
    (instrument.detector != null && scene.model !== instrument.detector) ||
    (instrument.threshold != null && scene.standard !== instrument.threshold)
  )
    return "stale";
  if (scene.duplicateOf) return "duplicate";
  if (scene.review?.excluded) return "excluded-by-user";
  if (capturePrecision(scene.image) !== "day") return "no-exact-date";
  if (sourceClassOf(scene.image) == null) return "unknown-source";
  if (
    scene.image.resolutionM == null ||
    scene.image.resolutionM > ADMISSIBLE_RESOLUTION_M
  )
    return "too-coarse";
  if ((scene.tileCoverage ?? 0) < ADMISSIBLE_TILE_COVERAGE) return "incomplete";
  if (!scene.outline?.areaSqm || scene.outline.kind === "none")
    return "no-outline";
  if (scene.roofMask == null) return "no-roof-mask";
  if (scene.absence) return scene.absence;
  const day = scene.image.capturedAt!.slice(0, 10);
  if (closedOn(store.ticker, day)) return "store-closed";
  if (!quarterEnds) return null;
  if (quarterEnds.length === 0) return "no-quarters";
  return quarterIndex(quarterEnds, day) == null ? "outside-quarters" : null;
}

/** Why none of a store's images enters a figure of its chain; null: they may. */
export function storeExclusion(
  store: Pick<Store, "ownLot" | "lot">,
  quarterEnds?: readonly string[],
): StoreExclusion | null {
  if (store.ownLot === false) return "shared-lot";
  if (lotEstimated(store)) return "lot-estimated";
  if (lotUnanswered(store)) return "lot-unanswered";
  return quarterEnds?.length === 0 ? "no-quarters" : null;
}

/**
 * The same as `imageExclusion` for the fill a store shows of its own: a shared
 * lot or a chain without quarters keeps one, although the figures leave it
 * out. An estimated area has none. Never call an image used because of this.
 */
export function ownFillExclusion(
  scene: SeriesScene,
  store: Pick<Store, "ownLot" | "ticker" | "lot">,
  instrument?: Instrument,
  quarterEnds?: readonly string[],
): ExclusionReason | null {
  const own = { ...store, ownLot: true };
  const ends = quarterEnds?.length ? quarterEnds : undefined;
  return imageExclusion(scene, own, instrument, ends);
}
