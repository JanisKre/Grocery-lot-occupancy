import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { emptyImageryMetadata } from "@shared/imagery-metadata";
import type { StoreRef } from "@shared/ipc-schema";
import { sceneKey } from "@shared/image-series";
import type { StoreInput } from "@shared/types";
import { closeCacheDb } from "../db/cache-database";
import { closeDb } from "../db/database";
import { saveScannedScene } from "../db/image-series.repo";
import { encodeVehicles } from "./image-series/box-codec";

/** A throw-away profile for tests that go through the real databases. */
export const testProfile = mkdtempSync(join(tmpdir(), "glo-test-"));
afterAll(() => {
  closeDb();
  closeCacheDb();
  rmSync(testProfile, { recursive: true, force: true });
});

/** A made-up store of a listed chain; `n` moves it 1 km east each. */
export function storeInput(
  n = 0,
  change: Partial<StoreInput> = {},
): StoreInput & { source: "import" } {
  return {
    name: `Store ${n}`,
    chain: "Kroger",
    ticker: "KR",
    state: "OH",
    address: `${n + 1} Test Road`,
    lat: 40,
    lon: -83 + n * 0.012,
    ...change,
    source: "import",
  };
}

/** A square lot around a point, about 100 m wide. */
export function lotAround(
  lat: number,
  lon: number,
  half = 0.0005,
): { type: "Polygon"; coordinates: [number, number][][] } {
  return {
    type: "Polygon",
    coordinates: [
      [
        [lon - half, lat - half],
        [lon + half, lat - half],
        [lon + half, lat + half],
        [lon - half, lat + half],
        [lon - half, lat - half],
      ],
    ],
  };
}

export const TEST_MODEL = "test@1";

/**
 * Stores a counted image with `count` vehicles on the lot. One of the
 * user's own images enters no quarterly figure: its kind of source is unknown.
 */
export function countedImage(
  ref: StoreRef,
  at: { lat: number; lon: number },
  capturedAt: string,
  count: number,
  kind: "esri-wayback" | "custom" = "esri-wayback",
): string {
  const image: ImageryCandidate = {
    id: `${kind}:${capturedAt}`,
    kind,
    label: kind === "custom" ? "Own images" : "Esri Wayback",
    capturedAt,
    dateSource: "esri-wayback-metadata",
    publishedAt: capturedAt,
    resolutionM: 0.15,
    zoom: 20,
    attribution: "test",
    ...(kind === "esri-wayback"
      ? {
          wayback: { release: 1, publishedAt: capturedAt },
          esri: {
            ...emptyImageryMetadata("esri", 20),
            available: true,
            source: "Vantor",
            resolutionM: 0.15,
            capturedAt,
          },
        }
      : {}),
  };
  const key = sceneKey(image);
  saveScannedScene(
    ref,
    {
      key,
      image,
      status: "done",
      scannedAt: "2026-12-01T00:00:00.000Z",
      model: TEST_MODEL,
      radiusM: 125,
      captureZoom: 20,
      tileCoverage: 1,
      roofMask: "OSM buildings",
      candidates: count,
      thresholds: [0.3],
      standard: 0.3,
    },
    encodeVehicles({
      roofs: [],
      vehicles: Array.from({ length: count }, (_, i) => ({
        lat: at.lat,
        lon: at.lon - 0.0004 + (0.0008 * i) / count,
        score: 0.9,
        kept: [1],
        roof: -1,
      })),
    }),
  );
  return key;
}
