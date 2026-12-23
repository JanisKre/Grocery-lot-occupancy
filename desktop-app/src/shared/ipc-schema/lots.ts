/** Parking areas OpenStreetMap knows around a store. */
import { z } from "zod";
import { BoundaryGeometrySchema } from "../types/geometry";
import { LotAreaRefSchema, SharedLotSignSchema } from "../types/store";

export const LotCandidateSchema = z.object({
  osm: LotAreaRefSchema,
  /** The parking area less the buildings on it. */
  polygon: BoundaryGeometrySchema,
  areaSqm: z.number().positive(),
  /** Spaces written at the area on the map, not checked; absent: none. */
  statedSpaces: z.number().int().positive().optional(),
  /** From the store's point to the nearest edge, metres. */
  distanceM: z.number().nonnegative(),
  /** It touches the store's building (within a few metres). */
  adjoinsStore: z.boolean(),
  /** Part of the outline the app would propose. */
  suggested: z.boolean(),
});
export type LotCandidate = z.infer<typeof LotCandidateSchema>;

export const LotCandidatesSchema = z.object({
  /** The store's building; null: none is mapped. */
  building: BoundaryGeometrySchema.nullable(),
  /** Nearest first; empty: no parking area is mapped within 300 m. */
  candidates: z.array(LotCandidateSchema).max(200),
  /** What speaks against the suggested areas being the store's alone. */
  mayBeShared: z.array(SharedLotSignSchema).max(4),
  attribution: z.string().max(200),
});
export type LotCandidates = z.infer<typeof LotCandidatesSchema>;
