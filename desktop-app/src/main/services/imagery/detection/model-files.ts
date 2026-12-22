import { createHash } from "crypto";
import { app } from "electron";
import { closeSync, existsSync, fstatSync, openSync, readFileSync } from "fs";
import { basename, join } from "path";
import {
  parseVehicleModelManifest,
  type VehicleModelManifest,
} from "@shared/model-manifest";
import { MODEL_FILENAME, MODEL_RELEASE } from "@shared/model-release";

/** Finds the vehicle model on this computer and checks its file. */

/** Folder models are downloaded to (survives updates). */
export function modelsDir(): string {
  return join(app.getPath("userData"), "models");
}

export interface ResolvedModel {
  path: string;
  manifest: VehicleModelManifest;
}

/**
 * The manifest next to a model (`<name>.json`). Null without a valid one: how
 * to read the model's output is then unknown.
 */
export function loadModelManifest(
  modelPath: string,
): VehicleModelManifest | null {
  try {
    return parseVehicleModelManifest(
      JSON.parse(readFileSync(modelPath.replace(/\.onnx$/i, ".json"), "utf8")),
    );
  } catch {
    return null;
  }
}

/**
 * Whether the manifest names the ONNX file of the pinned release model.
 * Only meaningful together with `modelMatchesManifest`.
 */
export function isReleaseModel(
  manifest: Pick<VehicleModelManifest, "sha256">,
): boolean {
  return manifest.sha256 === MODEL_RELEASE.manifest.sha256;
}

/** Files already checked against their manifest, by path, size and mtime. */
const verified = new Map<string, boolean>();

/**
 * Whether the ONNX file is the one its manifest describes. Checked before a
 * model is loaded, not only when it is downloaded: a file swapped or cut
 * short would otherwise reach onnxruntime's parser. Hashed once per file
 * version. A manifest without a checksum is refused.
 */
export function modelMatchesManifest(
  modelPath: string,
  manifest: VehicleModelManifest,
): boolean {
  if (!manifest.sha256) {
    console.error(
      `Model ${basename(modelPath)} has no checksum in its manifest; not loaded.`,
    );
    return false;
  }
  let fd: number;
  try {
    // One open file for the cache key and the hash: with two calls by path a
    // file swapped in between would be cached under the key of the old one.
    fd = openSync(modelPath, "r");
  } catch {
    return false;
  }
  try {
    const stat = fstatSync(fd);
    const key = `${modelPath}:${stat.size}:${stat.mtimeMs}:${manifest.sha256}`;
    const known = verified.get(key);
    if (known !== undefined) return known;
    const ok =
      createHash("sha256").update(readFileSync(fd)).digest("hex") ===
      manifest.sha256;
    if (!ok)
      console.error(
        `Model ${modelPath} does not match the checksum in its manifest; not loaded.`,
      );
    verified.set(key, ok);
    return ok;
  } catch {
    return false;
  } finally {
    closeSync(fd);
  }
}

/**
 * The installed model. `userData/models` first (the download and
 * `training/export.py --install` place models there), then the one packaged
 * with the app and the local copy of a development build. With `verify` a
 * file that fails its checksum is skipped and the next one is used.
 */
export function resolveModel(verify = false): ResolvedModel | null {
  const dirs = [
    modelsDir(),
    join(process.resourcesPath ?? "", "models"),
    join(app.getAppPath(), "resources", "models"),
    join(app.getAppPath(), "..", "resources", "models"),
  ];
  for (const dir of dirs) {
    const path = join(dir, MODEL_FILENAME);
    if (!existsSync(path)) continue;
    const manifest = loadModelManifest(path);
    if (!manifest?.sha256) continue;
    if (verify && !modelMatchesManifest(path, manifest)) continue;
    return { path, manifest };
  }
  return null;
}
