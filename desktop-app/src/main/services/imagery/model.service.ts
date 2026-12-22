import { createHash } from "crypto";
import { createReadStream, createWriteStream, existsSync } from "fs";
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
import { appError, errorCode } from "@shared/errors";
import { resetDetector } from "./detection.service";
import { modelsDir } from "./detection/model-files";
import { untilAborted } from "../core/abort";
import { fetchWithResilience } from "../core/http.service";

type DownloadProgress = (
  receivedBytes: number,
  totalBytes: number | null,
) => void;

let running: Promise<void> | null = null;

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
  onProgress: DownloadProgress,
  signal: AbortSignal,
  release: ModelRelease = MODEL_RELEASE,
  targetDir: string = modelsDir(),
): Promise<void> {
  // A job and the settings page may both ask: the second waits for the first.
  while (running) {
    await untilAborted(
      running.catch(() => undefined),
      signal,
    );
    if (existsSync(join(targetDir, MODEL_FILENAME))) return;
  }
  running = install(onProgress, signal, release, targetDir);
  try {
    await running;
  } finally {
    running = null;
  }
}

async function install(
  onProgress: DownloadProgress,
  signal: AbortSignal,
  release: ModelRelease,
  targetDir: string,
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
    if (signal.aborted || errorCode(err)) throw err;
    throw appError(
      "MODEL_DOWNLOAD_FAILED",
      err instanceof Error ? err.message : String(err),
    );
  }
}

async function downloadTo(
  url: string,
  path: string,
  signal: AbortSignal,
  timeoutMs: number,
  onProgress: DownloadProgress,
): Promise<void> {
  const res = await fetchWithResilience(
    url,
    { signal },
    { retries: 0, timeoutMs },
  );
  if (res.status === 404)
    throw appError("MODEL_UNAVAILABLE", `there is no model at ${url}`);
  if (!res.ok || !res.body)
    throw new Error(`the server answered HTTP ${res.status}`);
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
