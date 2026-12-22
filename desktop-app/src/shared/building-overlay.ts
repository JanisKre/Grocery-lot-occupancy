import { z } from "zod";
import { METRES_PER_DEGREE } from "./geo";

/**
 * Building footprints around a store, as the roof mask of the vehicle count
 * sees them (main/services/imagery/detection/roof-mask.ts). A display aid
 * that explains why detections on roofs were removed; it changes no count.
 * The footprints are OpenStreetMap's.
 */

/**
 * - `roof`: detections on it are removed from the count,
 * - `parking`: a car park by its OSM tags, never masked,
 * - `deck`: a roof whose detections are kept because they are packed like
 *   on a parking deck.
 */
export const BUILDING_OVERLAY_ROLES = ["roof", "parking", "deck"] as const;
export const BuildingOverlayRoleSchema = z.enum(BUILDING_OVERLAY_ROLES);
export type BuildingOverlayRole = z.infer<typeof BuildingOverlayRoleSchema>;

/** Smallest and largest area (half side, metres) one lookup may cover. */
export const BUILDING_OVERLAY_MIN_RADIUS_M = 250;
export const BUILDING_OVERLAY_MAX_RADIUS_M = 600;

/** Most vehicle points one request may carry (IPC guard). */
export const MAX_BUILDING_OVERLAY_VEHICLES = 5_000;
/** Most footprints one answer may carry; a dense city block stays below. */
export const MAX_BUILDING_OVERLAY_BUILDINGS = 3_000;

const LonLatSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
const RingSchema = z.array(LonLatSchema).min(4).max(5_000);

export const BuildingOverlayRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** The shown image's vehicles (box centres), for the deck rule. */
  vehicles: z.array(LonLatSchema).max(MAX_BUILDING_OVERLAY_VEHICLES),
  /** Half side of the area to cover: the lot with a margin. */
  radiusM: z
    .number()
    .min(BUILDING_OVERLAY_MIN_RADIUS_M)
    .max(BUILDING_OVERLAY_MAX_RADIUS_M),
});
export type BuildingOverlayRequest = z.infer<
  typeof BuildingOverlayRequestSchema
>;

export const BuildingOverlayBuildingSchema = z.object({
  ring: RingSchema,
  /** Courtyards: open ground inside the footprint, not masked. */
  holes: z.array(RingSchema).max(100).optional(),
  role: BuildingOverlayRoleSchema,
});
export type BuildingOverlayBuilding = z.infer<
  typeof BuildingOverlayBuildingSchema
>;

export const BuildingOverlaySchema = z.object({
  /** False: OpenStreetMap did not answer, so nothing is known. */
  available: z.boolean(),
  buildings: z
    .array(BuildingOverlayBuildingSchema)
    .max(MAX_BUILDING_OVERLAY_BUILDINGS),
  attribution: z.string().max(200),
  /** The answer was cut: some buildings may be missing. */
  truncated: z.boolean(),
  /** Half side of the area covered. */
  radiusM: z.number().positive(),
});
export type BuildingOverlay = z.infer<typeof BuildingOverlaySchema>;

/** Beyond the farthest point of the lot, so its surroundings are drawn too. */
const RADIUS_MARGIN_M = 60;

/**
 * Half side of the area the overlay covers for a store: far enough to hold
 * every given point of the lot (outline corners, counted vehicles) plus a
 * margin, within the limits one lookup may ask for.
 */
export function buildingOverlayRadiusM(
  lat: number,
  lon: number,
  points: readonly (readonly [number, number])[],
): number {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  let reach = 0;
  for (const [pLon, pLat] of points) {
    reach = Math.max(
      reach,
      Math.abs(pLon - lon) * METRES_PER_DEGREE * cosLat,
      Math.abs(pLat - lat) * METRES_PER_DEGREE,
    );
  }
  return Math.min(
    BUILDING_OVERLAY_MAX_RADIUS_M,
    Math.max(BUILDING_OVERLAY_MIN_RADIUS_M, Math.ceil(reach + RADIUS_MARGIN_M)),
  );
}
