/** Share prices the user brings: loaded from a data provider, or files. */
import { z } from "zod";
import { IsoDaySchema, TimestampSchema } from "./geometry";
import { TickerSchema } from "./store";

/**
 * `chain`: a firm's share. `market`: the series returns are adjusted by;
 * there is one, and storing another replaces it.
 */
export const PriceRoleSchema = z.enum(["chain", "market"]);
export type PriceRole = z.infer<typeof PriceRoleSchema>;

/** Suggested symbol of the market series: a fund on the S&P 500. */
export const DEFAULT_MARKET_SYMBOL = "SPY";

/** The data providers, the suggested one first. */
export const PriceProviderSchema = z.enum(["twelvedata", "eodhd"]);
export type PriceProvider = z.infer<typeof PriceProviderSchema>;

export const PriceSourceSchema = z.enum([
  "file",
  ...PriceProviderSchema.options,
  "synthetic",
]);
export type PriceSource = z.infer<typeof PriceSourceSchema>;

/** A larger move from one close to the next, up or down, is a jump. */
export const PRICE_JUMP = 0.25;

/** A day whose close jumped: a split nobody adjusted for, or a real move. */
export const PriceJumpSchema = z.object({
  day: IsoDaySchema,
  /** Change on the previous close, percent. */
  percent: z.number(),
  /** The user confirmed it as a real move (`prices:confirmJump`). */
  confirmed: z.boolean(),
});
export type PriceJump = z.infer<typeof PriceJumpSchema>;

/** A stored series without its prices, for lists and provenance. */
export const PriceSeriesInfoSchema = z.object({
  symbol: TickerSchema,
  role: PriceRoleSchema,
  source: PriceSourceSchema,
  /** File name, or the provider's name. */
  sourceName: z.string().max(300),
  retrievedAt: TimestampSchema,
  /** SHA-256 of the file or of the provider's answer. */
  hash: z.string().max(64),
  /**
   * True: closes adjusted for splits and dividends. False: raw closes, so
   * returns are "price return, dividends not included".
   */
  adjusted: z.boolean(),
  /**
   * Every jump, oldest first. A window that touches one that is not
   * confirmed gives no return ("possible-split"), adjusted or not. Day and
   * size of one in the held-out period are returns of that period: they are
   * left out here until it is opened (prices.service.ts).
   */
  jumps: z.array(PriceJumpSchema).max(20_000),
  /** Jumps left out that nobody has confirmed; absent: none. */
  heldOutJumps: z.number().int().positive().optional(),
  days: z.number().int().positive(),
  from: IsoDaySchema,
  to: IsoDaySchema,
});
export type PriceSeriesInfo = z.infer<typeof PriceSeriesInfoSchema>;

// --- File import ---------------------------------------------------------------

export const PRICE_FILE_MAX_CHARS = 5_000_000;

/** Column headers (exact text) of a price file. */
export const PriceColumnsSchema = z.object({
  date: z.string().min(1).max(200),
  close: z.string().min(1).max(200).nullable(),
  adjusted: z.string().min(1).max(200).nullable(),
});
export type PriceColumns = z.infer<typeof PriceColumnsSchema>;

/** Why a price file is refused as a whole; nothing of it is stored. */
export const PriceFileProblemSchema = z.enum([
  "no-date-column",
  "no-price-column",
  "no-rows",
  "bad-date",
  /** 03/04/2024 style dates that fit both day and month order. */
  "ambiguous-date",
  "duplicate-date",
  "future-date",
  "bad-price",
  "price-not-positive",
]);
export type PriceFileProblem = z.infer<typeof PriceFileProblemSchema>;

export const PricePreviewSchema = z.object({
  headers: z.array(z.string()).max(200),
  /** The columns used: the requested ones, or the app's guess. */
  columns: PriceColumnsSchema.nullable(),
  /** Empty: the file can be imported. */
  problems: z.array(
    z.object({
      code: PriceFileProblemSchema,
      /** First row it occurs in (1-based, header = 1), and how many rows. */
      row: z.number().int().positive().nullable(),
      rows: z.number().int().nonnegative(),
    }),
  ),
  days: z.number().int().nonnegative(),
  from: IsoDaySchema.nullable(),
  to: IsoDaySchema.nullable(),
  /** The file has an adjusted close; it is then the one that is used. */
  adjusted: z.boolean(),
  /** The first days with a move above 25 %, without the held-out period's. */
  jumps: z.array(IsoDaySchema).max(50),
  /** How many the held-out period has; absent: none. */
  heldOutJumps: z.number().int().positive().optional(),
});
export type PricePreview = z.infer<typeof PricePreviewSchema>;
