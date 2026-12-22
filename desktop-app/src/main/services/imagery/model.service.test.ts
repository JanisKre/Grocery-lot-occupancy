import { createHash } from "crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MODEL_RELEASE,
  ModelReleaseSchema,
  type ModelRelease,
} from "@shared/model-release";

const fetchMock = vi.fn();
const resetDetectorMock = vi.fn();

vi.mock("../core/http.service", () => ({
  fetchWithResilience: (...args: unknown[]) => fetchMock(...args),
}));
vi.mock("./detection/model-files", () => ({ modelsDir: () => "/unused" }));
vi.mock("./detection.service", () => ({
  resetDetector: () => resetDetectorMock(),
}));

const { downloadModel } = await import("./model.service");

const sha = (data: Buffer | string): string =>
  createHash("sha256").update(data).digest("hex");

const onnxBytes = Buffer.from("fake onnx model bytes");
const URL_OF_MODEL =
  "https://huggingface.co/owner/repo/resolve/0123456789abcdef0123456789abcdef01234567/some_model.onnx";

function releaseFor(onnx: Buffer): ModelRelease {
  return ModelReleaseSchema.parse({
    url: URL_OF_MODEL,
    manifest: {
      schemaVersion: 1,
      name: "lot_vehicles",
      version: "test",
      task: "obb",
      imgsz: 640,
      gsdM: 0.1,
      classes: { "0": "car" },
      vehicleClasses: { "0": "car" },
      sha256: sha(onnx),
    },
  });
}

function serve(body: Buffer | null): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      body === null
        ? new Response("missing", { status: 404 })
        : new Response(new Uint8Array(body), {
            headers: { "content-length": String(body.length) },
          }),
    ),
  );
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-download-"));
  fetchMock.mockReset();
  resetDetectorMock.mockReset();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("model release pin", () => {
  it("names one file that cannot change, and its checksum", () => {
    expect(MODEL_RELEASE.url).toMatch(/\/resolve\/[0-9a-f]{40}\//);
    expect(MODEL_RELEASE.manifest.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(MODEL_RELEASE.manifest.name).toBe("lot_vehicles");
  });

  it.each([
    "https://huggingface.co/owner/repo/resolve/main/model.onnx",
    "https://github.com/owner/repo/releases/latest/download/model.onnx",
    "https://example.com/owner/repo/resolve/0123456789abcdef0123456789abcdef01234567/model.onnx",
  ])("refuses an address that can change or lies elsewhere: %s", (url) => {
    expect(
      ModelReleaseSchema.safeParse({ ...MODEL_RELEASE, url }).success,
    ).toBe(false);
  });

  it("accepts a model release on GitHub", () => {
    const url =
      "https://github.com/owner/repo/releases/download/model-lot-vehicles-2027-01-05-round-03/lot_vehicles.onnx";
    expect(
      ModelReleaseSchema.safeParse({ ...MODEL_RELEASE, url }).success,
    ).toBe(true);
  });
});

describe("downloadModel", () => {
  it("installs the model under the app's own name with the app's manifest", async () => {
    serve(onnxBytes);
    const release = releaseFor(onnxBytes);
    const progress = vi.fn();

    await downloadModel(progress, new AbortController().signal, release, dir);

    expect(readFileSync(join(dir, "lot_vehicles.onnx"))).toEqual(onnxBytes);
    expect(
      JSON.parse(readFileSync(join(dir, "lot_vehicles.json"), "utf8")),
    ).toEqual(release.manifest);
    expect(progress).toHaveBeenLastCalledWith(
      onnxBytes.length,
      onnxBytes.length,
    );
    expect(resetDetectorMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.map((call) => call[0] as string)).toEqual([
      URL_OF_MODEL,
    ]);
  });

  it("rejects a model whose bytes differ from the pinned hash and leaves nothing behind", async () => {
    serve(Buffer.from("tampered"));

    await expect(
      downloadModel(
        vi.fn(),
        new AbortController().signal,
        releaseFor(onnxBytes),
        dir,
      ),
    ).rejects.toThrow(/pinned checksum/);
    expect(readdirSync(dir)).toEqual([]);
    expect(resetDetectorMock).not.toHaveBeenCalled();
  });

  it("is sent once when two ask for it at the same time", async () => {
    serve(onnxBytes);
    const release = releaseFor(onnxBytes);
    const { signal } = new AbortController();
    await Promise.all([
      downloadModel(vi.fn(), signal, release, dir),
      downloadModel(vi.fn(), signal, release, dir),
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(readFileSync(join(dir, "lot_vehicles.onnx"))).toEqual(onnxBytes);
  });

  it("says with a code that the download failed, and can start again", async () => {
    const release = releaseFor(onnxBytes);
    const { signal } = new AbortController();
    const load = (): Promise<void> =>
      downloadModel(vi.fn(), signal, release, dir);
    fetchMock.mockResolvedValueOnce(new Response("bad", { status: 502 }));
    await expect(load()).rejects.toThrow(/^MODEL_DOWNLOAD_FAILED: .*HTTP 502/);
    fetchMock.mockRejectedValueOnce(new Error("socket hang up"));
    await expect(load()).rejects.toThrow(/^MODEL_DOWNLOAD_FAILED: socket/);
    serve(Buffer.from("tampered"));
    await expect(load()).rejects.toThrow(/^MODEL_DOWNLOAD_FAILED: .*checksum/);
    expect(readdirSync(dir)).toEqual([]);
    serve(onnxBytes);
    await load();
    expect(readFileSync(join(dir, "lot_vehicles.onnx"))).toEqual(onnxBytes);
  });

  it("does not call a cancelled download a failed one", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(() => {
      controller.abort();
      return Promise.reject(new DOMException("stopped", "AbortError"));
    });
    await expect(
      downloadModel(vi.fn(), controller.signal, releaseFor(onnxBytes), dir),
    ).rejects.toThrow(/^stopped/);
  });

  it("says with a code that the model is not there", async () => {
    serve(null);

    await expect(
      downloadModel(
        vi.fn(),
        new AbortController().signal,
        releaseFor(onnxBytes),
        dir,
      ),
    ).rejects.toThrow(/^MODEL_UNAVAILABLE: /);
    expect(readdirSync(dir)).toEqual([]);
  });
});
