/** Stores, their parking-lot outlines and the watchlists that hold them. */
import { z } from "zod";
import {
  BoundaryGeometrySchema,
  IsoDaySchema,
  TimestampSchema,
} from "./geometry";

/** Ids the main process assigns to watchlists, stores and conversations. */
export const IdSchema = z.string().min(1).max(200);

export const STORE_NOTES_MAX_LENGTH = 10_000;
/** Stores one watchlist holds. */
export const WATCHLIST_MAX_STORES = 20_000;

/** A share's ticker symbol, in capitals ("WMT", "BRK.B"). */
export const TickerSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9.-]{0,9}$/, "ticker symbol expected");

/** "way/42692832": the object a location or an outline was read from. */
export const OsmRefSchema = z.string().regex(/^(node|way|relation)\/\d{1,20}$/);
/**
 * A parking area. The vector tiles give no object ids: "tile/" is then
 * followed by a number made from the area's position (vector-tiles.ts). It
 * names nothing on openstreetmap.org.
 */
export const LotAreaRefSchema = z
  .string()
  .regex(/^(way|relation|tile)\/\d{1,20}$/);

// --- Parking lot -------------------------------------------------------------

/**
 * Why a proposed outline may take in more than the store's own lot. Read off
 * the map alone, never off a count (the rules: main process, lot-finder.ts).
 */
export const SharedLotSignSchema = z.enum([
  /** Other buildings of some size stand at the lot. */
  "other-buildings",
  /** The store's building holds several shops. */
  "shops-in-building",
  /** Larger than a grocery store's lot is. */
  "too-large",
  /**
   * Another store of the bundled list stands at it, or another store of the
   * watchlist has the same parking area.
   */
  "other-store",
]);
export type SharedLotSign = z.infer<typeof SharedLotSignSchema>;

/** Why an area was only estimated. */
export const EstimateReasonSchema = z.enum([
  /** No map server answered; the next analysis asks again. */
  "no-map-answer",
  /** The map answered and has no parking area for this store. */
  "not-mapped",
]);
export type EstimateReason = z.infer<typeof EstimateReasonSchema>;

/**
 * Parking spaces OpenStreetMap states for an outline. A check on the capacity
 * from the area and data for a robustness run; no figure divides by it.
 * Only plausible numbers are kept (main process, mapped-spaces.ts).
 */
export const MappedSpacesSchema = z.object({
  /**
   * "capacity-tag": the number written at the parking areas. "counted": the
   * single spaces drawn inside the outline.
   */
  origin: z.enum(["capacity-tag", "counted"]),
  spaces: z.number().int().positive(),
  /** Day OpenStreetMap was asked. */
  date: IsoDaySchema,
});
export type MappedSpaces = z.infer<typeof MappedSpacesSchema>;

/** The customer parking lot of a store. */
export const LotOutlineSchema = z.object({
  polygon: BoundaryGeometrySchema,
  /** Area without holes, m². Capacity follows from it (`capacityOf`). */
  areaSqm: z.number().positive(),
  /**
   * "estimated": no parking area is known, so it is the ground around the
   * store's building (main process, lot-finder.ts). It shows how many
   * vehicles stand there and enters no figure: no capacity, no fill rate.
   * It cannot be confirmed as it stands (LOT_NOT_DRAWN): it holds streets
   * and yards too. Drawing the lot, from this shape or anew, replaces it.
   */
  source: z.enum(["osm", "manual", "synthetic", "estimated"]),
  /**
   * "tiles": read from OpenStreetMap's vector tiles because no server for the
   * full data answered. They say nothing about the type of a car park (one
   * with several storeys looks like an open lot unless it is mapped as a
   * building) or about opening dates. Absent: the full data, or drawn.
   */
  detail: z.literal("tiles").optional(),
  /**
   * With source "estimated". Absent in lists of an earlier version: not
   * known, so the map is asked once more (`estimateReasonOf`).
   */
  estimateReason: EstimateReasonSchema.optional(),
  /** Day the outline was read from OpenStreetMap, estimated or drawn. */
  date: IsoDaySchema,
  /** True until a person confirmed the outline on the map. */
  needsCheck: z.boolean(),
  /** The parking areas it was built from (source "osm"). */
  osm: z.array(LotAreaRefSchema).max(200).optional(),
  /** Absent: none is mapped, none is plausible, or read before this existed. */
  mappedSpaces: z.array(MappedSpacesSchema).min(1).max(2).optional(),
  /**
   * Signs found with a proposal; absent: none. They stay when the outline is
   * confirmed: only `Store.ownLot` answers them, or an outline drawn by hand.
   */
  mayBeShared: z.array(SharedLotSignSchema).min(1).max(4).optional(),
});
export type LotOutline = z.infer<typeof LotOutlineSchema>;

/**
 * The lot's outline in an earlier period, drawn on an archived image:
 * images taken before `until` are counted inside it instead of today's.
 */
export const BoundaryPeriodSchema = z.object({
  until: IsoDaySchema,
  polygon: BoundaryGeometrySchema,
  areaSqm: z.number().positive(),
  createdAt: TimestampSchema,
});
export type BoundaryPeriod = z.infer<typeof BoundaryPeriodSchema>;

/** Earlier outlines kept per store. */
export const BOUNDARY_PERIODS_MAX = 12;

// --- Store -------------------------------------------------------------------

/** Where a store's location comes from. */
export const StoreSourceSchema = z.enum([
  /** The bundled list of US stores (OpenStreetMap, ODbL). */
  "catalogue",
  /** A row of an imported file. */
  "import",
  /** An address searched or a point set by hand. */
  "manual",
  /** The synthetic example. */
  "synthetic",
]);
export type StoreSource = z.infer<typeof StoreSourceSchema>;

/** What the user or a list states about a store; the app adds the rest. */
export const StoreInputSchema = z.object({
  name: z.string().trim().min(1).max(300),
  /** The chain (firm) the store belongs to, e.g. "Kroger". */
  chain: z.string().trim().min(1).max(200),
  /** The brand on the building where it differs, e.g. "Ralphs". */
  banner: z.string().trim().max(200).optional(),
  /** Null: the chain has no listed share, or none is known. */
  ticker: TickerSchema.nullable(),
  address: z.string().trim().max(500).optional(),
  /** Two-letter US state; null when unknown. */
  state: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  postcode: z.string().trim().max(20).optional(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  osm: OsmRefSchema.optional(),
  source: StoreSourceSchema,
  /** Day the source was read, where it states one. */
  retrievedOn: IsoDaySchema.optional(),
  notes: z.string().max(STORE_NOTES_MAX_LENGTH).optional(),
});
export type StoreInput = z.infer<typeof StoreInputSchema>;

export const StoreSchema = StoreInputSchema.extend({
  id: IdSchema,
  addedAt: TimestampSchema,
  /** Absent: no outline is known, so nothing is counted. */
  lot: LotOutlineSchema.optional(),
  /**
   * OpenStreetMap was asked on this day, has no parking area to propose, and
   * the ground around the store is no room for one; the lot has to be drawn. Goes when an outline is set or the store moves.
   * Never set when no server answered.
   */
  lotLookup: z
    .object({ date: IsoDaySchema, found: z.literal(false) })
    .optional(),
  /**
   * Whether the lot serves this store alone. False: shared with other
   * shops, left out of every quarterly figure. Absent: not answered yet;
   * left out as well if `lot.mayBeShared` is set (`lotUnanswered`), else
   * included, and the interface says how many such stores there are.
   */
  ownLot: z.boolean().optional(),
  boundaryPeriods: z
    .array(BoundaryPeriodSchema)
    .max(BOUNDARY_PERIODS_MAX)
    .optional(),
  /**
   * Opening date of the shop or its building on OpenStreetMap: a year, a
   * month or a day. Images before it, and up to 13 months after it, enter no
   * figure (analysis/presence.ts). Absent: the map states none.
   */
  openedOn: z
    .string()
    .regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/)
    .optional(),
});
export type Store = z.infer<typeof StoreSchema>;

/**
 * Changes to one store. An absent key stays as it is, null clears it. The
 * main process computes area, date and source of an outline itself.
 */
export const StorePatchSchema = z
  .object({
    name: StoreInputSchema.shape.name,
    chain: StoreInputSchema.shape.chain,
    ticker: TickerSchema.nullable(),
    address: z.string().trim().max(500).nullable(),
    state: StoreInputSchema.shape.state,
    postcode: z.string().trim().max(20).nullable(),
    lat: StoreInputSchema.shape.lat,
    lon: StoreInputSchema.shape.lon,
    notes: z.string().max(STORE_NOTES_MAX_LENGTH).nullable(),
    ownLot: z.boolean().nullable(),
    /** A drawn or edited outline (counts as confirmed); null removes it. */
    lot: z.object({ polygon: BoundaryGeometrySchema }).nullable(),
    /**
     * The person looked at the outline on the map and agrees with it.
     * Refused for an estimated one.
     */
    lotConfirmed: z.literal(true),
    /** Replaces the list of earlier outlines. */
    boundaryPeriods: z
      .array(BoundaryPeriodSchema.pick({ until: true, polygon: true }))
      .max(BOUNDARY_PERIODS_MAX),
  })
  .partial()
  .strict();
export type StorePatch = z.infer<typeof StorePatchSchema>;

// --- Watchlist ---------------------------------------------------------------

export const WatchlistNameSchema = z.string().trim().min(1).max(200);

export const WatchlistSchema = z.object({
  id: IdSchema,
  name: WatchlistNameSchema,
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  /**
   * The synthetic example: fictional chains, invented counts and prices.
   * It cannot be edited or mixed with real stores, and every view and
   * export of it says so.
   */
  synthetic: z.boolean(),
  stores: z.array(StoreSchema).max(WATCHLIST_MAX_STORES),
});
export type Watchlist = z.infer<typeof WatchlistSchema>;

export const WatchlistSummarySchema = WatchlistSchema.omit({
  stores: true,
}).extend({ stores: z.number().int().nonnegative() });
export type WatchlistSummary = z.infer<typeof WatchlistSummarySchema>;
