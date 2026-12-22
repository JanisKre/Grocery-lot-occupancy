import type { SeriesScene } from "@shared/image-series";
import type { Store } from "@shared/types";

/** The outline an image was counted inside: today's, or an earlier one. */
export function shownOutline(
  store: Store,
  scene: SeriesScene | undefined,
): Store["lot"] | NonNullable<Store["boundaryPeriods"]>[number] | undefined {
  if (scene?.outline?.kind !== "period") return store.lot;
  return (
    store.boundaryPeriods?.find((p) => p.until === scene.outline?.until) ??
    store.lot
  );
}
