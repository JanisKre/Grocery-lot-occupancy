/** Outline geometries (GeoJSON, rings of [lon, lat]) and calendar days. */
import { z } from "zod";

/** A calendar day, "YYYY-MM-DD". */
export const IsoDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** An ISO timestamp as the app writes it. */
export const TimestampSchema = z.string().min(1).max(40);

const PositionSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
const RingSchema = z.array(PositionSchema).min(4).max(10_000);

/** Holes are kept: a planted island or a building inside a lot is not lot. */
export const PolygonSchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z.array(RingSchema).min(1).max(500),
});
export type Polygon = z.infer<typeof PolygonSchema>;

/** A lot in several parts, for example split by a driveway. */
export const MultiPolygonSchema = z.object({
  type: z.literal("MultiPolygon"),
  coordinates: z.array(z.array(RingSchema).min(1).max(500)).min(1).max(200),
});
export type MultiPolygon = z.infer<typeof MultiPolygonSchema>;

export const BoundaryGeometrySchema = z.union([
  PolygonSchema,
  MultiPolygonSchema,
]);
export type BoundaryGeometry = z.infer<typeof BoundaryGeometrySchema>;
