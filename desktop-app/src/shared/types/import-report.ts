/** Store file import: issues, report and parsed rows. */
import { z } from "zod";
import { ImportColumnSchema } from "../import-fields";
import { StoreInputSchema } from "./store";

export const ImportIssueSchema = z.object({
  /** Row of the file, 1-based; the header is row 1. */
  row: z.number().int().positive(),
  code: z.enum([
    "no-name",
    "no-chain",
    "no-location",
    "bad-coordinates",
    "bad-ticker",
    "bad-state",
    "too-long",
  ]),
  /** Errors skip the row, warnings drop the one value. */
  severity: z.enum(["error", "warning"]),
});
export type ImportIssue = z.infer<typeof ImportIssueSchema>;

/**
 * A row of the file. Without coordinates it has an address and must be
 * geocoded (`geocode:search`) before it can become a store.
 */
export const ImportRowSchema = StoreInputSchema.omit({
  lat: true,
  lon: true,
}).extend({
  row: z.number().int().positive(),
  lat: StoreInputSchema.shape.lat.nullable(),
  lon: StoreInputSchema.shape.lon.nullable(),
});
export type ImportRow = z.infer<typeof ImportRowSchema>;

/** Merged stores named in one answer. */
export const MERGED_STORES_MAX = 100;

const NamedPlaceSchema = z.object({
  name: z.string(),
  address: z.string().nullable(),
  lat: z.number(),
  lon: z.number(),
});
/** A store that was not added because the watchlist has it already. */
export const MergedStoreSchema = NamedPlaceSchema.extend({
  /** Its place in the list that was sent. */
  index: z.number().int().nonnegative(),
  of: NamedPlaceSchema,
});
export type MergedStore = z.infer<typeof MergedStoreSchema>;

export const ImportResultSchema = z.object({
  rows: z.array(ImportRowSchema),
  /** Data rows in the file, the skipped ones included. */
  totalRows: z.number().int().nonnegative(),
  /** Rows that repeat an earlier row of the file (left out). */
  duplicateRows: z.number().int().nonnegative(),
  /** Which ones, and the row each repeats. The main process always sends it. */
  repeats: z
    .array(
      z.object({
        row: z.number().int().positive(),
        of: z.number().int().positive(),
      }),
    )
    .optional(),
  /** Every column of the header with the field it feeds. */
  columns: z.array(ImportColumnSchema).max(500),
  issues: z.array(ImportIssueSchema),
});
export type ImportResult = z.infer<typeof ImportResultSchema>;
