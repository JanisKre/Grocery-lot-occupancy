import { utilityProcess } from "electron";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => "/nowhere", getAppPath: () => "/nowhere" },
  utilityProcess: { fork: vi.fn() },
}));

import type { VehicleModelManifest } from "@shared/model-manifest";
import { keptAtIndex } from "@shared/threshold-sweep";
import { OnnxYoloDetector } from "./detection.service";
import {
  effectiveThreshold,
  nms,
  nmsOptionsFor,
  nmsSweep,
  thresholdMask,
  type VehicleCandidate,
} from "./detection/yolo";
import type { AerialCapture } from "./tiles.service";

/**
 * The sweep over a whole image against a stand-in for the model that "sees"
 * the vehicles of a made-up lot inside each window.
 */
const manifest: VehicleModelManifest = {
  schemaVersion: 1,
  name: "lot_vehicles",
  version: "test",
  task: "obb",
  outputFormat: "raw",
  imgsz: 640,
  gsdM: 0.1,
  classes: { "0": "car", "1": "large vehicle" },
  vehicleClasses: { "0": "car", "1": "truck" },
  classOffsets: { "1": 0.13 },
  trainingData: [],
  limitations: [],
};
const offsetOf = (c: VehicleCandidate): number =>
  manifest.classOffsets[String(c.classId)] ?? 0;

// A lot wider and taller than one window, so vehicles on a window seam are
// seen twice. Seeded clusters of overlapping candidates in two classes.
const [width, height] = [1000, 800];
let seed = 11;
const random = (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const scene: VehicleCandidate[] = [];
for (let cluster = 0; cluster < 90; cluster++) {
  const [cx, cy] = [20 + random() * 960, 20 + random() * 760];
  const angle = random() * Math.PI;
  for (let i = 0; i < 1 + Math.floor(random() * 4); i++) {
    const truck = random() < 0.3;
    scene.push({
      cx: cx + (random() - 0.5) * 16,
      cy: cy + (random() - 0.5) * 16,
      w: 38 + random() * 14,
      h: 19,
      angle: angle + (random() - 0.5) * 0.2,
      score: 0.1 + random() * 0.8,
      classId: truck ? 1 : 0,
      classLabel: truck ? "truck" : "car",
    });
  }
}

// Each pixel carries its own position, so the stand-in knows which window
// it was handed.
const rgba = new Uint8Array(width * height * 4);
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++)
    rgba.set([x >> 8, x & 255, y >> 8, y & 255], (y * width + x) * 4);

const image: AerialCapture = {
  rgba,
  width,
  height,
  originLon: 0,
  originLat: 0.0004,
  lonSpan: (width * manifest.gsdM) / 111_320,
  latSpan: 0.0008,
  zoom: 20,
  tileCount: 1,
  validTileCount: 1,
};

interface Request {
  type: string;
  id: string;
  pixels: Uint8Array;
  width: number;
  height: number;
  thresholds: number[];
}

function forkSceneWorker(): void {
  vi.mocked(utilityProcess.fork).mockImplementation(() => {
    const listeners: Array<(message: unknown) => void> = [];
    const answer = (message: unknown): void =>
      queueMicrotask(() => listeners.forEach((l) => l(message)));
    return {
      on(event: string, listener: (message: unknown) => void) {
        if (event === "message") listeners.push(listener);
      },
      postMessage(message: Request) {
        if (message.type === "init") return answer({ type: "ready" });
        const cropX = (message.pixels[0] << 8) | message.pixels[1];
        const cropY = (message.pixels[2] << 8) | message.pixels[3];
        const seen = scene
          .filter(
            (c) =>
              c.cx >= cropX &&
              c.cx < cropX + message.width &&
              c.cy >= cropY &&
              c.cy < cropY + message.height,
          )
          .map((c) => ({
            ...c,
            cx: c.cx - cropX,
            cy: c.cy - cropY,
            kept: thresholdMask(c.score, offsetOf(c), message.thresholds),
          }));
        answer({
          type: "result",
          id: message.id,
          detections: nmsSweep(seen, nmsOptionsFor(manifest.task)),
        });
      },
    } as never;
  });
}

describe("OnnxYoloDetector.sweep", () => {
  it("merges the windows and counts like a run of its own per threshold", async () => {
    forkSceneWorker();
    const detector = new OnnxYoloDetector({ path: "/m.onnx", manifest });
    const sweep = await detector.sweep(image);
    expect(sweep.standard).toBe(0.22);
    expect(sweep.thresholds).toContain(0.22);

    const countAt = (index: number): number =>
      sweep.vehicles.filter((v) => keptAtIndex(v.kept, index)).length;
    // All candidates lie in some window; without seams the count at a
    // threshold is one NMS over the scene.
    for (const threshold of [0.1, 0.22, 0.4, 0.6]) {
      const alone = nms(
        scene.filter(
          (c) => c.score >= effectiveThreshold(threshold, offsetOf(c)),
        ),
        nmsOptionsFor(manifest.task),
      );
      const counted = countAt(sweep.thresholds.indexOf(threshold));
      expect(Math.abs(counted - alone.length)).toBeLessThanOrEqual(2);
    }
    expect(countAt(0)).toBeGreaterThan(50);
    expect(countAt(sweep.thresholds.length - 1)).toBeLessThan(countAt(0));
  });

  it("places vehicles and their corners on the map, north up", async () => {
    forkSceneWorker();
    const detector = new OnnxYoloDetector({ path: "/m.onnx", manifest });
    const { vehicles } = await detector.sweep(image);
    for (const v of vehicles) {
      const mean = (axis: 0 | 1): number =>
        v.corners.reduce((sum, corner) => sum + corner[axis], 0) / 4;
      expect(mean(0)).toBeCloseTo(v.lon, 10);
      expect(mean(1)).toBeCloseTo(v.lat, 10);
    }
    const top = scene.reduce((a, b) => (b.cy < a.cy ? b : a));
    const northmost = vehicles.reduce((a, b) => (b.lat > a.lat ? b : a));
    expect(northmost.lat).toBeCloseTo(0.0004 - (top.cy / height) * 0.0008, 5);
  });

  it("uses the threshold the model was calibrated at", async () => {
    forkSceneWorker();
    const detector = new OnnxYoloDetector({
      path: "/m.onnx",
      manifest: { ...manifest, defaultConfidence: 0.905 },
    });
    const sweep = await detector.sweep(image);
    expect(sweep.standard).toBe(0.905);
    expect(sweep.thresholds.at(-1)).toBe(0.905);
  });
});
