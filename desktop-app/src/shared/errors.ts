import { EGRESS_BLOCKED } from "./egress-hosts";
import { SCAN_BUSY, SCAN_NEEDS_MODEL, SCAN_NO_IMAGES } from "./image-series";
import { LLM_EMPTY_ANSWER, LLM_NOT_CONFIGURED } from "./llm-config";
import { AI_BLOCKED_BY_POLICY } from "./policy";
import { PROXY_AUTH_MISSING } from "./proxy-auth";
import { EXPORT_PILOT_ONLY } from "./types/exports";

/**
 * Errors the window explains in its own language. The main process throws
 * `appError(code, detail)`; its message is "CODE: English detail" and reaches
 * the renderer wrapped by Electron, so the code is searched, not compared.
 */
export const ERROR_CODES = [
  /** The watchlist was deleted, or the store is not in it. */
  "NOT_FOUND",
  /** The example cannot be edited, scanned or mixed with real stores. */
  "SYNTHETIC_READONLY",
  "WATCHLIST_FULL",
  /** Not a watchlist file, or a damaged one. */
  "WATCHLIST_FILE_INVALID",
  /** The file named was moved or deleted. */
  "FILE_NOT_FOUND",
  /** A store list that cannot be read: damaged, or no spreadsheet at all. */
  "IMPORT_FILE_INVALID",
  /** The window sent what the main process does not take, e.g. too much. */
  "REQUEST_INVALID",
  /** Another job of the same kind is running. */
  "JOB_BUSY",
  /** No OpenStreetMap server answered. */
  "OSM_UNAVAILABLE",
  "PRICE_FILE_INVALID",
  "OUTCOME_FILE_INVALID",
  "PRICE_KEY_MISSING",
  "PRICE_KEY_REJECTED",
  "PRICE_SYMBOL_UNKNOWN",
  "PRICE_LIMIT_REACHED",
  "PRICE_UNAVAILABLE",
  /** The administrator switched the price provider off. */
  "PRICE_BLOCKED_BY_POLICY",
  /** The outline crosses itself or has no area. */
  "OUTLINE_INVALID",
  /** An estimated area was to be taken as the lot without a change. */
  "LOT_NOT_DRAWN",
  /** The model release does not exist (yet), so nothing can be downloaded. */
  "MODEL_UNAVAILABLE",
  /** Its download failed or arrived damaged. Nothing is lost; try again. */
  "MODEL_DOWNLOAD_FAILED",
  SCAN_NEEDS_MODEL,
  SCAN_NO_IMAGES,
  SCAN_BUSY,
  EXPORT_PILOT_ONLY,
  EGRESS_BLOCKED,
  PROXY_AUTH_MISSING,
  AI_BLOCKED_BY_POLICY,
  LLM_NOT_CONFIGURED,
  LLM_EMPTY_ANSWER,
  /** A pilot-only image may be shown to a model on this computer only. */
  "AI_IMAGE_LOCAL_ONLY",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export function appError(code: ErrorCode, detail: string): Error {
  return new Error(`${code}: ${detail}`);
}

/** The code in an error's message, or null for an unexpected error. */
export function errorCode(error: unknown): ErrorCode | null {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    ERROR_CODES.find((code) =>
      new RegExp(`(^|[^A-Z_])${code}($|[^A-Z_])`).test(message),
    ) ?? null
  );
}
