#!/usr/bin/env node
/**
 * Puts the pinned vehicle-detection model (src/shared/model-release.json)
 * into resources/models/ so electron-builder bundles it into the installer.
 * The file is checked against its pinned SHA-256; a missing file or a
 * mismatch fails the build instead of shipping an app without a model.
 *
 *   node scripts/fetch-release-model.mjs            # download if not present
 *   node scripts/fetch-release-model.mjs --check    # verify the present file only
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const release = JSON.parse(
  await readFile(join(root, "src/shared/model-release.json"), "utf8"),
);
const targetDir = join(root, "resources/models");
const checkOnly = process.argv.includes("--check");

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const path = join(targetDir, "lot_vehicles.onnx");
const pinned = release.manifest.sha256;

// The same rule as PINNED_URL in src/shared/model-release.ts.
if (
  !/^https:\/\/(huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}|github\.com\/[\w.-]+\/[\w.-]+\/releases\/download\/model-[a-z0-9._-]+)\/[a-z0-9_]+\.onnx$/.test(
    release.url,
  )
) {
  throw new Error(`not a pinned model address: ${release.url}`);
}

await mkdir(targetDir, { recursive: true });
if (existsSync(path) && sha256(await readFile(path)) === pinned) {
  console.log("lot_vehicles.onnx: present, checksum ok");
} else if (checkOnly) {
  throw new Error(`lot_vehicles.onnx: missing or wrong in ${targetDir}`);
} else {
  const res = await fetch(release.url);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${release.url}`);
  const body = Buffer.from(await res.arrayBuffer());
  const actual = sha256(body);
  if (actual !== pinned) {
    throw new Error(`checksum ${actual} does not match pinned ${pinned}`);
  }
  const tmp = `${path}.download`;
  await writeFile(tmp, body);
  await rename(tmp, path).catch(async (err) => {
    await rm(tmp, { force: true });
    throw err;
  });
  console.log(
    `lot_vehicles.onnx: ${release.manifest.version}, ${body.length} bytes`,
  );
}
if (!checkOnly) {
  await writeFile(
    join(targetDir, "lot_vehicles.json"),
    `${JSON.stringify(release.manifest, null, 2)}\n`,
  );
}
