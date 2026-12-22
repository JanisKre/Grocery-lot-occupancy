import { z } from "zod";
import { VehicleModelManifestSchema } from "./model-manifest";
import releaseJson from "./model-release.json";

/**
 * The vehicle-detection model the app ships with: the address of one ONNX
 * file that cannot change (a commit on Hugging Face or a `model-*` release on
 * GitHub, whose tags are immutable), and its manifest with the file's
 * SHA-256. The release build (`scripts/fetch-release-model.mjs`) bundles the
 * model into the installer; the app downloads the same file when a build has
 * none (development builds). Pinning the hash here means neither path trusts
 * whatever the server currently serves.
 *
 * To ship a new model: publish the ONNX file, then update address and
 * manifest in `model-release.json`. See docs/detection-benchmark.md.
 */

const PINNED_URL =
  /^https:\/\/(huggingface\.co\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/resolve\/[0-9a-f]{40}|github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/releases\/download\/model-[a-z0-9._-]+)\/[a-z0-9_]+\.onnx$/;

export const ModelReleaseSchema = z.object({
  url: z.string().regex(PINNED_URL, "not a pinned model address"),
  manifest: VehicleModelManifestSchema.required({ sha256: true }),
});
export type ModelRelease = z.infer<typeof ModelReleaseSchema>;

export const MODEL_RELEASE: ModelRelease =
  ModelReleaseSchema.parse(releaseJson);

/** Name of the model on this computer, whatever it is called at its source. */
export const MODEL_FILENAME = "lot_vehicles.onnx";
export const MANIFEST_FILENAME = "lot_vehicles.json";
