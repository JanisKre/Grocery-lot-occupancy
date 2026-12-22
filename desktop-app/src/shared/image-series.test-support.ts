/** Images and scenes for tests: counted, dated, sharp and complete. */
import type { ImageryCandidate } from "./imagery-sources";
import { sceneKey, type SeriesScene } from "./image-series";

export function archived(
  capturedAt: string | null,
  source = "Vantor",
  extra: Partial<ImageryCandidate> = {},
): ImageryCandidate {
  return {
    id: `wayback:1:z20:${capturedAt}`,
    kind: "esri-wayback",
    label: "Wayback 2024-01-01",
    capturedAt,
    dateSource: capturedAt ? "esri-wayback-metadata" : "none",
    publishedAt: "2024-01-01",
    resolutionM: 0.3,
    zoom: 20,
    attribution: "Esri",
    esri: {
      provider: "esri",
      zoom: 20,
      available: true,
      capturedAt,
      source,
      collection: null,
      description: null,
      resolutionM: 0.3,
      mosaicResolutionM: null,
      accuracyM: null,
      minZoom: null,
      maxZoom: null,
      release: null,
    },
    wayback: { release: 1, publishedAt: "2024-01-01" },
    ...extra,
  };
}

/** A scene counted at 0.2, 0.3 (the standard) and 0.4. */
export function counted(
  image: ImageryCandidate,
  counts: number[],
  extra: Partial<SeriesScene> = {},
): SeriesScene {
  return {
    key: sceneKey(image),
    image,
    status: "done",
    model: "lot_vehicles 1",
    tileCoverage: 1,
    captureZoom: 20,
    roofMask: "OSM",
    thresholds: [0.2, 0.3, 0.4],
    standard: 0.3,
    counts,
    outline: { kind: "current", areaSqm: 3_000 },
    ...extra,
  };
}
