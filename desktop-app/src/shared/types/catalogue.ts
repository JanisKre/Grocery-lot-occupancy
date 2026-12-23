/**
 * The bundled list of US stores (datasets/): OpenStreetMap, ODbL 1.0, and the
 * stores missing there from All The Places, CC0.
 */
import { z } from "zod";
import { IsoDaySchema } from "./geometry";
import { StoreInputSchema, TickerSchema } from "./store";

/** Segments of the study specification, section 3. */
export const SEGMENTS = [
  "food_consumables",
  "apparel_department",
  "home_hardlines",
] as const;
export const SegmentSchema = z.enum(SEGMENTS);
export type Segment = z.infer<typeof SegmentSchema>;

/** Seed of every sample of the study (specification, section 3). */
export const STUDY_SEED = 20261221;

export const CatalogueChainSchema = z.object({
  ticker: TickerSchema,
  chain: z.string(),
  segment: SegmentSchema,
  /** Sells groceries in every store. */
  grocery: z.boolean(),
  /** Last year the share was listed; null while it is. */
  delistedIn: z.number().int().nullable(),
  stores: z.number().int().nonnegative(),
  banners: z.array(
    z.object({
      banner: z.string(),
      stores: z.number().int().nonnegative(),
    }),
  ),
  /** Stores per state; stores without a state are in `withoutState`. */
  states: z.record(z.string(), z.number().int().positive()),
  withoutState: z.number().int().nonnegative(),
});
export type CatalogueChain = z.infer<typeof CatalogueChainSchema>;

export const CatalogueSchema = z.object({
  chains: z.array(CatalogueChainSchema),
  retrievedOn: IsoDaySchema,
  /** To be shown wherever the list is. */
  attribution: z.string(),
});
export type Catalogue = z.infer<typeof CatalogueSchema>;

/** Most stores one draw returns. */
export const CATALOGUE_SAMPLE_MAX = 10_000;

export const CatalogueSampleRequestSchema = z.object({
  tickers: z.array(TickerSchema).min(1).max(100),
  /** Stores per chain, drawn at random; null: every matching store. */
  perChain: z.number().int().min(1).max(CATALOGUE_SAMPLE_MAX).nullable(),
  /** Only these states; null: all, stores without a state included. */
  states: z
    .array(z.string().regex(/^[A-Z]{2}$/))
    .min(1)
    .max(60)
    .nullable(),
  /** The same seed and filter always draw the same stores. */
  seed: z.number().int().min(0).max(4_294_967_295),
  /** Stores the watchlist still holds; absent: it is a new one. */
  room: z.number().int().min(0).max(CATALOGUE_SAMPLE_MAX).optional(),
});
export type CatalogueSampleRequest = z.infer<
  typeof CatalogueSampleRequestSchema
>;

export const CatalogueSampleSchema = z.object({
  stores: z
    .array(StoreInputSchema.extend({ source: z.literal("catalogue") }))
    .max(CATALOGUE_SAMPLE_MAX),
  chains: z.array(
    z.object({
      ticker: TickerSchema,
      /** Stores that match the filter. */
      matching: z.number().int().nonnegative(),
      /** Of those as many as were asked for (`perChain`). */
      requested: z.number().int().nonnegative(),
      /** Fewer than requested when there is no room for all (`drawSizes`). */
      drawn: z.number().int().nonnegative(),
    }),
  ),
  /** More stores were asked for than there is room for. */
  truncated: z.boolean(),
});
export type CatalogueSample = z.infer<typeof CatalogueSampleSchema>;
