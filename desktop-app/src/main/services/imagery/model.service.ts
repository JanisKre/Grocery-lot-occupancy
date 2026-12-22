import { createHash } from "crypto";
import { createReadStream, createWriteStream } from "fs";
import { mkdir, rename, unlink, writeFile } from "fs/promises";
import { join } from "path";
import { pipeline } from "stream/promises";
import { Readable } from "stream";
import {
  MANIFEST_FILENAME,
  MODEL_FILENAME,
  MODEL_RELEASE,
  type ModelRelease,
} from "@shared/model-release";
import { appError } from "@shared/errors";
import { resetDetector } from "./detection.service";
import { modelsDir } from "./detection/model-files";
import { fetchWithResilience } from "../core/http.service";

/**
 * Downloads the pinned vehicle detection model (@shared/model-release) into
 * `userData/models/`, which survives app updates. Release builds bundle the
 * same file, so only a build without a model downloads it.
 *
 * The model goes to a temp file and is checked against the SHA-256 pinned in
 * the app. Only then is it renamed into place, after its manifest, which
 * comes with the app: an abort never leaves a model that is recognized as
 * "present" without its manifest.
 */
export async function downloadModel(
  onProgress: (receivedBytes: number, totalBytes: number | null) => void,
  signal: AbortSignal,
  release: ModelRelease = MODEL_RELEASE,
  targetDir: string = modelsDir(),
): Promise<void> {
  await mkdir(targetDir, { recursive: true });
  const onnxPath = join(targetDir, MODEL_FILENAME);
  const manifestPath = join(targetDir, MANIFEST_FILENAME);
  const onnxTmp = `${onnxPath}.download`;
  const manifestTmp = `${manifestPath}.download`;

  try {
    await downloadTo(release.url, onnxTmp, signal, 120_000, onProgress);
    await verifySha256(onnxTmp, release.manifest.sha256, MODEL_FILENAME);
    await writeFile(
      manifestTmp,
      `${JSON.stringify(release.manifest, null, 2)}\n`,
    );

    await rename(manifestTmp, manifestPath);
    await rename(onnxTmp, onnxPath);
    resetDetector();
  } catch (err) {
    for (const tmp of [onnxTmp, manifestTmp]) {
      await unlink(tmp).catch(() => {
        // Temp file doesn't exist or couldn't be removed — doesn't matter.
      });
    }
    throw err;
  }
}

async function downloadTo(
  url: string,
  path: string,
  signal: AbortSignal,
  timeoutMs: number,
  onProgress: (receivedBytes: number, totalBytes: number | null) => void,
): Promise<void> {
  const res = await fetchWithResilience(
    url,
    { signal },
    { retries: 0, timeoutMs },
  );
  if (res.status === 404)
    throw appError("MODEL_UNAVAILABLE", `there is no model at ${url}`);
  if (!res.ok || !res.body)
    throw new Error(`Download failed: HTTP ${res.status}`);
  const totalBytes = Number(res.headers.get("content-length")) || null;
  let receivedBytes = 0;
  const nodeStream = Readable.fromWeb(
    res.body as unknown as import("stream/web").ReadableStream,
  );
  nodeStream.on("data", (chunk: Buffer) => {
    receivedBytes += chunk.length;
    onProgress(receivedBytes, totalBytes);
  });
  await pipeline(nodeStream, createWriteStream(path), { signal });
}

async function verifySha256(
  path: string,
  expected: string,
  name: string,
): Promise<void> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  if (hash.digest("hex") !== expected) {
    throw new Error(`Downloaded ${name} does not match its pinned checksum`);
  }
}
