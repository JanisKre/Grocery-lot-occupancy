/** Fill of single stores, for the map, the store list and store details. */
import { z } from "zod";
import { StoreExclusionSchema } from "./analysis";
import { IsoDaySchema } from "./geometry";
import { IdSchema } from "./store";

const Count = z.number().int().nonnegative();

export const StoreOccupancySchema = z.object({
  storeId: IdSchema,
  /**
   * Parking spaces, from the outline's area; null: no outline, or only an
   * estimated area (`leftOut` "lot-estimated": `vehicles` is all there is).
   */
  capacity: z.number().positive().nullable(),
  /** Archived images found, counted, failed and used in the figures. */
  images: Count,
  counted: Count,
  failed: Count,
  usable: Count,
  /**
   * The map did not answer and the store is unfinished: its area is only
   * estimated for that reason (`estimateReasonOf`), or this many of its
   * counted images lack the building outlines. The next analysis catches up.
   */
  awaitsMap: z.boolean(),
  withoutBuildings: Count,
  /** Vehicles the detector counted on the lot, over all counted images. */
  vehicles: Count,
  /**
   * Images held back until a person says whether the store was there
   * (`store-maybe-absent`); not among `usable`.
   */
  toConfirm: Count,
  /**
   * Why no image of the store enters a figure of its chain; null: they may.
   * `latest` and `typicalFill` are then the store's own, not in the figures.
   */
  leftOut: StoreExclusionSchema.nullable(),
  /** Images behind `latest` and `typicalFill`; `usable` unless `leftOut`. */
  fillImages: Count,
  /** The newest of the `fillImages`. `fill` in percent, may exceed 100. */
  latest: z
    .object({ capturedAt: IsoDaySchema, count: Count, fill: z.number() })
    .nullable(),
  /** Median fill over the `fillImages`, percent. */
  typicalFill: z.number().nullable(),
});
export type StoreOccupancy = z.infer<typeof StoreOccupancySchema>;
