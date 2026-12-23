/** Tables and pictures that leave the app. */
import { z } from "zod";
import {
  FillBasisSchema,
  KnowledgeSchema,
  ReturnWindowSchema,
} from "./analysis";
import { LanguageSchema } from "./settings";
import { IdSchema, TickerSchema } from "./store";

export const ExportTableRequestSchema = z.object({
  watchlistId: IdSchema,
  format: z.enum(["csv", "xlsx"]),
  /** One row per chain-quarter, per store or per counted image. */
  rows: z.enum(["quarters", "stores", "images"]),
  window: ReturnWindowSchema,
  knowledge: KnowledgeSchema,
  /**
   * The measure of fill in the rows per chain-quarter. Always given, so that
   * no file holds another one than the page. Stores and images are written
   * as counted, and say so.
   */
  measure: FillBasisSchema,
  /**
   * Also write counts from Esri images and every figure built on them; each
   * such row then says "Esri Wayback: pilot only, not for publication".
   */
  includePilotOnly: z.boolean(),
  includeNotes: z.boolean(),
  /** Language of the headers and the save dialog. */
  locale: LanguageSchema,
});
export type ExportTableRequest = z.infer<typeof ExportTableRequestSchema>;

/** The replication package (services/export/replication.service.ts). */
export const ReplicationRequestSchema = z.object({
  watchlistId: IdSchema,
  /** Also write counts from Esri images; the manifest then says so. */
  includePilotOnly: z.boolean(),
});
export type ReplicationRequest = z.infer<typeof ReplicationRequestSchema>;

export const ReplicationResultSchema = z.object({
  /** Null: the user cancelled the dialog, or no image was left to write. */
  path: z.string().nullable(),
  images: z.number().int().nonnegative(),
  /** Images left out because they may only be used for a pilot. */
  withheld: z.number().int().nonnegative(),
});
export type ReplicationResult = z.infer<typeof ReplicationResultSchema>;

/** The draft of methods and results (services/export/report.service.ts). */
export const ReportRequestSchema = z.object({
  watchlistId: IdSchema,
  window: ReturnWindowSchema,
  knowledge: KnowledgeSchema,
  measure: FillBasisSchema,
  /** Also rest on counts from Esri images; the limitations then say so. */
  includePilotOnly: z.boolean(),
});
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

export const ReportResultSchema = z.object({
  /** Null: the user cancelled the dialog, or the watchlist has no chain. */
  path: z.string().nullable(),
});
export type ReportResult = z.infer<typeof ReportResultSchema>;

export const ExportTableResultSchema = z.object({
  /** Null: the user cancelled the dialog, or nothing was left to write. */
  path: z.string().nullable(),
  rows: z.number().int().nonnegative(),
  /** Rows left out because they rest on pilot-only images. */
  withheld: z.number().int().nonnegative(),
});
export type ExportTableResult = z.infer<typeof ExportTableResultSchema>;

/**
 * Start of the error of `view:capture` when the picture would show
 * pilot-only counts and `includePilotOnly` is false.
 */
export const EXPORT_PILOT_ONLY = "EXPORT_PILOT_ONLY";

/**
 * A picture of the card that carries `PICTURE_ATTRIBUTE` while the call
 * runs. The other fields say what the card shows, for the lines printed
 * below it: chain, window, images, prices, limitations.
 */
export const CaptureRequestSchema = z.object({
  mode: z.enum(["save", "clipboard"]),
  watchlistId: IdSchema,
  /** The chain shown; null: all chains of the watchlist. */
  ticker: TickerSchema.nullable(),
  /** Only this store is shown; null: all stores of the chain or chains. */
  storeId: IdSchema.nullable(),
  /** Null: the card shows no returns or prices. */
  window: ReturnWindowSchema.nullable(),
  knowledge: KnowledgeSchema,
  /** The measure of fill the card was asked for; the footer names it. */
  measure: FillBasisSchema,
  includePilotOnly: z.boolean(),
  locale: LanguageSchema,
});
export type CaptureRequest = z.infer<typeof CaptureRequestSchema>;
