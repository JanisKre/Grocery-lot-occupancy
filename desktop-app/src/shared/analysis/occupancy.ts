import { sceneCountAt, type SeriesScene } from "../image-series";
import type { Store, StoreOccupancy } from "../types";
import {
  awaitsMap,
  imageExclusion,
  lacksBuildings,
  lotCapacity,
  ownFillExclusion,
  storeExclusion,
  type Instrument,
} from "./admissibility";
import { capacityOf, median } from "./fill";

/** The images behind the fill a store shows, in its chain's figures or not. */
export function ownFillScenes(
  store: Store,
  scenes: readonly SeriesScene[],
  instrument?: Instrument,
  quarterEnds?: readonly string[],
): SeriesScene[] {
  return scenes.filter(
    (s) => ownFillExclusion(s, store, instrument, quarterEnds) == null,
  );
}

/**
 * One store's fill, and how many of its images enter the chain's figures:
 * `usable` counts by `imageExclusion`, like the quarters do.
 */
export function storeOccupancy(
  store: Store,
  scenes: readonly SeriesScene[],
  instrument?: Instrument,
  quarterEnds?: readonly string[],
): StoreOccupancy {
  const own = ownFillScenes(store, scenes, instrument, quarterEnds)
    .map((scene) => {
      const count = sceneCountAt(scene)!;
      return {
        capturedAt: scene.image.capturedAt!.slice(0, 10),
        count,
        fill: (100 * count) / capacityOf(scene.outline!.areaSqm!),
      };
    })
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  return {
    storeId: store.id,
    capacity: lotCapacity(store),
    images: scenes.length,
    counted: scenes.filter((s) => s.status === "done").length,
    failed: scenes.filter((s) => s.status === "failed").length,
    usable: scenes.filter(
      (s) => imageExclusion(s, store, instrument, quarterEnds) == null,
    ).length,
    awaitsMap: awaitsMap(store, scenes),
    withoutBuildings: scenes.filter(lacksBuildings).length,
    vehicles: scenes
      .filter((s) => s.status === "done")
      .reduce((sum, s) => sum + (sceneCountAt(s) ?? 0), 0),
    leftOut: storeExclusion(store, quarterEnds),
    toConfirm: scenes.filter(
      (s) =>
        ownFillExclusion(s, store, instrument, quarterEnds) ===
        "store-maybe-absent",
    ).length,
    fillImages: own.length,
    latest: own[0] ?? null,
    typicalFill: median(own.map((o) => o.fill)),
  };
}
