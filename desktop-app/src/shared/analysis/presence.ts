import { sceneCountAt, type SeriesScene } from "../image-series";
import type { Store } from "../types";
import { imageExclusion } from "./admissibility";
import { addDays, addMonths } from "./dates";
import { capacityOf, median } from "./fill";

/**
 * Images from before a store opened or after it closed show a meadow or an
 * empty lot. Counted as "0 vehicles", they would fake a rise or a fall. The
 * rule reads the store's own images, its opening date and the user's answers;
 * it knows no price and no sales.
 */

/** Below this fill, percent, an image may show no store. */
export const NEAR_EMPTY_FILL = 2;
/** Median fill, percent, from which on a near-empty lot is unlike the store. */
export const USUAL_FILL = 10;
/** Fewer other usable images say nothing about what is usual. */
export const MIN_OTHER_IMAGES = 3;
/** A store counts from this many months after its opening. */
export const NEW_STORE_MONTHS = 13;

type PresenceStore = Pick<Store, "ticker" | "openedOn">;

/** First and last day "2019", "2019-05" or "2019-05-14" can mean. */
function daysOf(date: string): { first: string; last: string } {
  const first = `${date}-01-01`.slice(0, 10);
  if (date.length === 10) return { first, last: first };
  const months = date.length === 4 ? 12 : 1;
  return { first, last: addDays(addMonths(first, months), -1) };
}

const dayOf = (scene: SeriesScene): string =>
  scene.image.capturedAt!.slice(0, 10);

function fillOf(scene: SeriesScene): number {
  return (100 * sceneCountAt(scene)!) / capacityOf(scene.outline!.areaSqm!);
}

/** What the opening date and the user's answers say about an image. */
function statedAbsence(
  store: PresenceStore,
  scenes: readonly SeriesScene[],
): (scene: SeriesScene) => SeriesScene["absence"] {
  const daysWith = (test: (s: SeriesScene) => boolean): string[] =>
    scenes.filter(test).map(dayOf).sort();
  const there = daysWith((s) => s.review?.storePresent === true);
  const notYet = daysWith((s) => s.review?.excluded === "not-open-yet").at(-1);
  const closed = daysWith((s) => s.review?.excluded === "closed-down")[0];
  const opened = store.openedOn ? daysOf(store.openedOn) : null;
  // A store seen before its opening date did not open on that date.
  const known = opened && !(there[0] < opened.first) ? opened : null;
  const countsFrom = known && addMonths(known.last, NEW_STORE_MONTHS);
  return (scene) => {
    const day = dayOf(scene);
    if (
      !scene.review?.storePresent &&
      ((notYet && day <= notYet) ||
        (closed && day >= closed) ||
        (known && day < known.first))
    )
      return "store-absent";
    return countsFrom && day < countsFrom ? "new-store" : undefined;
  };
}

/**
 * Near-empty images at the start and at the end of the usable series: those
 * before the first and after the last day with a fuller lot, or with the
 * user's word that the store was there.
 */
function maybeAbsent(usable: readonly SeriesScene[]): Set<SeriesScene> {
  const shows = (s: SeriesScene): boolean =>
    s.review?.storePresent === true || fillOf(s) >= NEAR_EMPTY_FILL;
  const days = usable.filter(shows).map(dayOf).sort();
  const outer = new Set(
    usable.filter(
      (s) => days.length === 0 || dayOf(s) < days[0] || dayOf(s) > days.at(-1)!,
    ),
  );
  const others = usable.filter((s) => !outer.has(s)).map(fillOf);
  return others.length < MIN_OTHER_IMAGES || median(others)! >= USUAL_FILL
    ? outer
    : new Set();
}

/** The scenes of one store, marked with `absence` where it applies. */
export function markAbsence(
  store: PresenceStore,
  scenes: readonly SeriesScene[],
): SeriesScene[] {
  const dated = scenes.filter((s) => s.image.capturedAt);
  const stated = statedAbsence(store, dated);
  const marked = scenes.map((scene): SeriesScene => {
    const absence = scene.image.capturedAt ? stated(scene) : undefined;
    return absence ? { ...scene, absence } : scene;
  });
  // A shared lot has a fill of its own, so it is judged like any other.
  const own = { ticker: store.ticker, ownLot: true };
  const maybe = maybeAbsent(
    marked.filter((scene) => imageExclusion(scene, own) == null),
  );
  return marked.map((scene) =>
    maybe.has(scene) ? { ...scene, absence: "store-maybe-absent" } : scene,
  );
}
