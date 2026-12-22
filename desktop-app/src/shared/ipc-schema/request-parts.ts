/**
 * Building blocks of the IPC request schemas in `../ipc-schema.ts`: shared
 * limits and small schemas.
 */
import { z } from "zod";
import { IdSchema } from "../types/store";

/** Longest text the renderer may put on the clipboard (a long chat answer). */
export const CLIPBOARD_TEXT_MAX_CHARS = 100_000;

/** Longest API key accepted for the key store (real keys are far shorter). */
export const API_KEY_MAX_CHARS = 4_000;
export const ApiKeySchema = z.string().trim().min(1).max(API_KEY_MAX_CHARS);

/** Coordinates in a request: a point on the globe, nothing else. */
export const PointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

/** Largest import the main process parses (about 20 MB of text). */
export const IMPORT_TEXT_MAX_CHARS = 20_000_000;
export const IMPORT_BASE64_MAX_CHARS = 28_000_000;

/** One store of a saved watchlist; main reads the rest from the database. */
export const StoreRefSchema = z.object({
  watchlistId: IdSchema,
  storeId: IdSchema,
});
export type StoreRef = z.infer<typeof StoreRefSchema>;

/** File written, or null when the user cancelled the dialog. */
export const SavedPathSchema = z.object({ path: z.string().nullable() });
export const OkSchema = z.object({ ok: z.boolean() });
