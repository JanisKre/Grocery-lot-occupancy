import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { utilityProcess } from "electron";

/**
 * Lifecycle of the ONNX inference processes (start, crash, timeout,
 * restart) and which models are loaded at all, against a stand-in
 * utilityProcess. No onnxruntime, no Electron.
 */

const paths = vi.hoisted(() => ({ userData: "" }));

vi.mock("electron", () => ({
  app: {
    getPath: vi.fn(() => paths.userData),
    getAppPath: vi.fn(() => paths.userData),
  },
  utilityProcess: { fork: vi.fn() },
}));

import { createHash } from "crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { VehicleModelManifest } from "@shared/model-manifest";
import { MODEL_FILENAME, MODEL_RELEASE } from "@shared/model-release";
import {
  activeModelId,
  installedModel,
  isCustomDetector,
  OnnxYoloDetector,
  resetDetector,
  sweepVehicles,
} from "./detection.service";
import {
  DetectionWorkerError,
  INFERENCE_TIMEOUT_MS,
  inferencePoolSize,
  WORKER_START_TIMEOUT_MS,
} from "./detection/inference-pool";
import {
  isReleaseModel,
  loadModelManifest,
  modelMatchesManifest,
} from "./detection/model-files";
import type { AerialCapture } from "./tiles.service";

const PINNED_SHA = MODEL_RELEASE.manifest.sha256;

const manifest: VehicleModelManifest = {
  schemaVersion: 1,
  name: "lot_vehicles",
  version: "test",
  task: "detect",
  outputFormat: "raw",
  imgsz: 640,
  gsdM: 0.1,
  classes: { "0": "car" },
  vehicleClasses: { "0": "car" },
  classOffsets: {},
  trainingData: [],
  limitations: [],
};

// 100 × 100 px at the model's 0.1 m/px: one window, no resampling.
const lonSpan = (100 * 0.1) / 111_320;
const image: AerialCapture = {
  rgba: new Uint8Array(100 * 100 * 4),
  width: 100,
  height: 100,
  originLon: 0,
  originLat: 0.00005,
  lonSpan,
  latSpan: 0.0001,
  zoom: 20,
  tileCount: 1,
  validTileCount: 1,
};

type Behaviour = {
  /** What the process does on "init". */
  init: "ready" | "error" | "exit" | "silent";
  /** What it does on "infer". */
  infer: "answer" | "silent" | "exit";
};

interface FakeProcess {
  kill: ReturnType<typeof vi.fn>;
  emit: (event: "message" | "exit", value?: unknown) => void;
}

/** Each fork takes the next behaviour; the last one repeats. */
function forkFakes(...behaviours: Behaviour[]): FakeProcess[] {
  const procs: FakeProcess[] = [];
  const fork = vi.mocked(utilityProcess.fork);
  fork.mockReset();
  fork.mockImplementation(() => {
    const behaviour = behaviours[Math.min(procs.length, behaviours.length - 1)];
    const listeners = { message: [], exit: [] } as Record<
      "message" | "exit",
      Array<(value: unknown) => void>
    >;
    let alive = true;
    const emit = (event: "message" | "exit", value?: unknown): void => {
      if (!alive) return;
      if (event === "exit") alive = false;
      for (const l of listeners[event]) l(value);
    };
    const later = (event: "message" | "exit", value?: unknown): void =>
      queueMicrotask(() => emit(event, value));
    const proc: FakeProcess = {
      kill: vi.fn(() => later("exit", 0)),
      emit,
    };
    procs.push(proc);
    return {
      on(event: "message" | "exit", listener: (value: unknown) => void) {
        listeners[event].push(listener);
      },
      kill: proc.kill,
      postMessage(message: { type: string; id?: string }) {
        if (message.type === "init") {
          if (behaviour.init === "ready") later("message", { type: "ready" });
          if (behaviour.init === "error")
            later("message", { type: "error", error: "Model load failed" });
          if (behaviour.init === "exit") later("exit", 1);
          return;
        }
        if (behaviour.infer === "answer") {
          later("message", {
            type: "result",
            id: message.id,
            detections: [
              {
                cx: 50,
                cy: 50,
                w: 40,
                h: 18,
                angle: 0,
                score: 0.9,
                classId: 0,
                classLabel: "car",
                kept: [1, 0, 0],
              },
            ],
          });
        }
        if (behaviour.infer === "exit") later("exit", 3);
      },
    } as never;
  });
  return procs;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("inference process lifecycle", () => {
  it("fails the count when the process dies while loading, and retries on the next one", async () => {
    forkFakes(
      { init: "exit", infer: "answer" },
      { init: "ready", infer: "answer" },
    );
    const detector = new OnnxYoloDetector({
      path: "/models/test.onnx",
      manifest,
    });

    const failure = await detector.sweep(image).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DetectionWorkerError);
    expect((failure as DetectionWorkerError).reason).toBe("load-failed");
    expect((failure as Error).message).toContain("lot_vehicles test");
    expect((failure as Error).message).toContain("exit code 1");

    // The failed start is not cached: the next count starts a new process.
    const ok = await detector.sweep(image);
    expect(ok.vehicles).toHaveLength(1);
  });

  it("fails the count and kills the process on a load error", async () => {
    const procs = forkFakes({ init: "error", infer: "answer" });
    const detector = new OnnxYoloDetector({
      path: "/models/test.onnx",
      manifest,
    });
    await expect(detector.warmUp()).rejects.toMatchObject({
      reason: "load-failed",
      message: expect.stringContaining("Model load failed"),
    });
    for (const proc of procs) expect(proc.kill).toHaveBeenCalled();
  });

  it("gives up on a model that never finishes loading", async () => {
    vi.useFakeTimers();
    const procs = forkFakes({ init: "silent", infer: "answer" });
    const detector = new OnnxYoloDetector({
      path: "/models/test.onnx",
      manifest,
    });
    const result = detector.sweep(image).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS);
    expect(await result).toMatchObject({ reason: "timeout" });
    expect(procs[0].kill).toHaveBeenCalled();
  });

  it("times out a window that never answers, then restarts the process", async () => {
    vi.useFakeTimers();
    const procs = forkFakes(
      { init: "ready", infer: "silent" },
      { init: "ready", infer: "answer" },
    );
    const detector = new OnnxYoloDetector({
      path: "/models/test.onnx",
      manifest,
    });
    const result = detector.sweep(image).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(INFERENCE_TIMEOUT_MS - 1);
    // Still waiting just before the limit.
    expect(procs[0].kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const failure = await result;
    expect(failure).toBeInstanceOf(DetectionWorkerError);
    expect(failure).toMatchObject({ reason: "timeout" });
    expect(procs[0].kill).toHaveBeenCalled();

    // The next count runs on a fresh process. A late "exit" of the killed
    // one does not touch it.
    const ok = detector.sweep(image);
    await vi.advanceTimersByTimeAsync(0);
    expect((await ok).vehicles).toHaveLength(1);
    expect(procs.length).toBe(2);
  });

  it("fails the running window when the process dies during inference", async () => {
    forkFakes(
      { init: "ready", infer: "exit" },
      { init: "ready", infer: "answer" },
    );
    const detector = new OnnxYoloDetector({
      path: "/models/test.onnx",
      manifest,
    });
    await expect(detector.sweep(image)).rejects.toMatchObject({
      reason: "exited",
      message: expect.stringContaining("exit code 3"),
    });
    expect((await detector.sweep(image)).vehicles).toHaveLength(1);
  });

  it("fails running windows when the detector is disposed", async () => {
    const procs = forkFakes({ init: "ready", infer: "silent" });
    const detector = new OnnxYoloDetector({
      path: "/models/test.onnx",
      manifest,
    });
    const result = detector.sweep(image);
    // Let the worker start and the window go out.
    await new Promise((resolve) => setTimeout(resolve, 0));
    detector.dispose();
    await expect(result).rejects.toMatchObject({ reason: "disposed" });
    expect(procs[0].kill).toHaveBeenCalled();
  });
});

describe("inference pool", () => {
  it("uses two processes on machines with at least four cores", () => {
    expect(inferencePoolSize(8)).toBe(2);
    expect(inferencePoolSize(4)).toBe(2);
    expect(inferencePoolSize(2)).toBe(1);
  });

  it("stops between windows when the scan is cancelled", async () => {
    forkFakes({ init: "ready", infer: "answer" });
    const detector = new OnnxYoloDetector({ path: "/m.onnx", manifest });
    await expect(
      detector.sweep(image, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("which installed model is loaded", () => {
  let models: string;

  beforeAll(() => {
    paths.userData = mkdtempSync(join(tmpdir(), "glo-models-"));
    models = join(paths.userData, "models");
  });

  function install(bytes: string, sha256: string | undefined): void {
    rmSync(models, { recursive: true, force: true });
    mkdirSync(models, { recursive: true });
    writeFileSync(join(models, MODEL_FILENAME), bytes);
    writeFileSync(
      join(models, MODEL_FILENAME.replace(".onnx", ".json")),
      JSON.stringify({ ...manifest, ...(sha256 ? { sha256 } : {}) }),
    );
    resetDetector();
  }
  const sha = (bytes: string): string =>
    createHash("sha256").update(bytes).digest("hex");

  it("counts nothing with a model whose manifest has no checksum", async () => {
    install("onnx bytes", undefined);
    expect(installedModel()).toBeNull();
    expect(activeModelId()).toBeNull();
    await expect(sweepVehicles(image)).rejects.toThrow(/No vehicle detection/);
  });

  it("refuses a model that does not match its checksum", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    install("onnx bytes", "a".repeat(64));
    expect(activeModelId()).toBeNull();
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("does not match the checksum"),
    );
  });

  it("loads a model from the training studio and marks it as custom", async () => {
    forkFakes({ init: "ready", infer: "answer" });
    install("studio bytes", sha("studio bytes"));
    expect(installedModel()).toEqual({
      name: "lot_vehicles test",
      isReleaseModel: false,
    });
    expect(isCustomDetector()).toBe(true);
    expect((await sweepVehicles(image)).vehicles).toHaveLength(1);
    resetDetector();
  });

  it("finds a model put into the folder while the app runs", () => {
    rmSync(models, { recursive: true, force: true });
    resetDetector();
    expect(activeModelId()).toBeNull();
    mkdirSync(models, { recursive: true });
    writeFileSync(join(models, MODEL_FILENAME), "own");
    writeFileSync(
      join(models, MODEL_FILENAME.replace(".onnx", ".json")),
      JSON.stringify({ ...manifest, sha256: sha("own") }),
    );
    expect(activeModelId()).toBe(`lot_vehicles@${sha("own").slice(0, 12)}`);
    resetDetector();
  });

  it("names the model in use, not a file installed while running", () => {
    install("first", sha("first"));
    const first = `lot_vehicles@${sha("first").slice(0, 12)}`;
    expect(activeModelId()).toBe(first);
    writeFileSync(join(models, MODEL_FILENAME), "second");
    writeFileSync(
      join(models, MODEL_FILENAME.replace(".onnx", ".json")),
      JSON.stringify({ ...manifest, sha256: sha("second") }),
    );
    expect(activeModelId()).toBe(first);
    resetDetector();
    expect(activeModelId()).toBe(`lot_vehicles@${sha("second").slice(0, 12)}`);
    resetDetector();
  });

  it("checks the file again after a change", () => {
    install("onnx bytes", sha("onnx bytes"));
    const path = join(models, MODEL_FILENAME);
    const described = { ...manifest, sha256: sha("onnx bytes") };
    expect(modelMatchesManifest(path, described)).toBe(true);
    writeFileSync(path, "other bytes!");
    expect(modelMatchesManifest(path, described)).toBe(false);
    expect(modelMatchesManifest(join(models, "none.onnx"), described)).toBe(
      false,
    );
  });

  it("reads no model without a valid manifest", () => {
    expect(loadModelManifest(join(models, "none.onnx"))).toBeNull();
  });

  it("knows the release model by its pinned hash", () => {
    expect(isReleaseModel({ sha256: PINNED_SHA })).toBe(true);
    expect(isReleaseModel({ sha256: "f".repeat(64) })).toBe(false);
    expect(isReleaseModel({})).toBe(false);
  });
});
