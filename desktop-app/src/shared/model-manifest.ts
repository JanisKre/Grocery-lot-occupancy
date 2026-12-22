import { z } from "zod";
import { VehicleClassSchema } from "./types";

/**
 * Sidecar manifest describing a vehicle-detection ONNX model
 * (`<model>.json` next to `<model>.onnx`). It tells the inference worker how
 * to read the model's output and at which ground resolution the model was
 * trained, so a retrained model can be swapped in without code changes.
 * `training/export.py` writes it; see docs/detection-benchmark.md.
 */

// JSON object keys are strings; class indices are parsed back to numbers.
const ClassIndexKey = z.string().regex(/^\d+$/);

export const VehicleModelManifestSchema = z.object({
  schemaVersion: z.literal(1),
  name: z.string().min(1).max(120),
  version: z.string().min(1).max(120),
  /** `detect`: axis-aligned boxes. `obb`: oriented boxes with an angle. */
  task: z.enum(["detect", "obb"]),
  /**
   * `raw`: Ultralytics head output `[1, 4 + nc (+1 angle), N]`, NMS in the app.
   * `end2end`: NMS-free output `[1, N, 6]` (x1,y1,x2,y2,score,cls) or
   * `[1, N, 7]` for obb (cx,cy,w,h,score,cls,angle).
   */
  outputFormat: z.enum(["raw", "end2end"]).default("raw"),
  /** Square model input size in pixels. */
  imgsz: z.number().int().min(160).max(2048),
  /** Ground resolution (m/px) the model was trained at; imagery is resampled to it. */
  gsdM: z.number().min(0.03).max(0.6),
  /** All model classes, index → name. */
  classes: z.record(ClassIndexKey, z.string()),
  /** Which model classes count as vehicles, index → product vehicle class. */
  vehicleClasses: z
    .record(ClassIndexKey, VehicleClassSchema)
    .refine((m) => Object.keys(m).length > 0, "no vehicle classes"),
  /** Added to the user's base confidence threshold, per model class. */
  classOffsets: z
    .record(ClassIndexKey, z.number().min(-0.5).max(0.5))
    .default({}),
  /**
   * Confidence the model's counts were calibrated at on held-out sites: the
   * fixed threshold of every quarterly figure. Absent: the app's default.
   */
  defaultConfidence: z.number().min(0.05).max(0.95).optional(),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  trainingData: z.array(z.string()).default([]),
  license: z.string().optional(),
  limitations: z.array(z.string()).default([]),
});
export type VehicleModelManifest = z.infer<typeof VehicleModelManifestSchema>;

/**
 * Limitation of every count made with a model that is not the
 * release model pinned in the app (@shared/model-release), typically one
 * the training studio installed (`training/export.py --install`). The file
 * matches the checksum in its own manifest, but no one except its maker
 * checked the model.
 */
export const CUSTOM_MODEL_LIMITATION =
  "Custom vehicle model, not the app's release model; not verified";

/** Parses a manifest file's JSON, returning null when it is not a valid manifest. */
export function parseVehicleModelManifest(
  json: unknown,
): VehicleModelManifest | null {
  const parsed = VehicleModelManifestSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}
