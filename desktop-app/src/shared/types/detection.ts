/** Vehicles the detector found on an image. */
import { z } from "zod";

/** Classes a detector model may tell apart; every one counts as a vehicle. */
export const VEHICLE_CLASSES = ["car", "van", "truck", "bus"] as const;
export const VehicleClassSchema = z.enum(VEHICLE_CLASSES);
export type VehicleClass = z.infer<typeof VehicleClassSchema>;

export const DetectionBoxSchema = z.object({
  // Normalized image coordinates [0..1] (origin top left)
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  score: z.number(),
  classLabel: VehicleClassSchema.optional(),
  // Geographic centre of the box (if georeferenced)
  lon: z.number().optional(),
  lat: z.number().optional(),
  /**
   * Georeferenced corners of the (possibly rotated) box as [lon, lat], in
   * drawing order. Display only: counts use the centre.
   */
  corners: z
    .array(z.tuple([z.number(), z.number()]))
    .length(4)
    .optional(),
});
export type DetectionBox = z.infer<typeof DetectionBoxSchema>;

/**
 * A detected vehicle of a threshold sweep: the box, plus the sweep
 * thresholds it is counted at (inside the outline, not on a roof), as a
 * bitset over the thresholds, 32 per word (`keptAtIndex`).
 */
export const VehicleSweepBoxSchema = DetectionBoxSchema.extend({
  kept: z.array(z.number().int().min(0).max(0xffffffff)).max(8),
});
export type VehicleSweepBox = z.infer<typeof VehicleSweepBoxSchema>;
