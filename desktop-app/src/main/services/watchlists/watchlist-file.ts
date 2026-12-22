import { randomUUID } from "node:crypto";
import { z } from "zod";
import { WATCHLIST_FILE_EXTENSION } from "@shared/constants";
import { appError } from "@shared/errors";
import {
  StoreSchema,
  WATCHLIST_MAX_STORES,
  WatchlistNameSchema,
  type Watchlist,
} from "@shared/types";
import { OSM_ATTRIBUTION } from "../lots/osm-areas";
import { insertNew } from "./watchlists.service";

/**
 * A watchlist as a file: its stores with outlines, without images, counts
 * or prices.
 */

const FORMAT = "grocery-lot-occupancy/watchlist";
export const WATCHLIST_FILE_MAX_BYTES = 200 * 1024 * 1024;
export const WATCHLIST_FILE_FILTER = {
  name: "Grocery Lot Occupancy",
  extension: WATCHLIST_FILE_EXTENSION,
};

const FileSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  name: WatchlistNameSchema,
  stores: z
    .array(
      StoreSchema.refine(
        (s) => s.source !== "synthetic" && s.lot?.source !== "synthetic",
        "synthetic stores do not belong in a watchlist file",
      ),
    )
    .max(WATCHLIST_MAX_STORES),
});

export function watchlistFile(watchlist: Watchlist): string {
  return JSON.stringify(
    {
      format: FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      attribution: OSM_ATTRIBUTION,
      name: watchlist.name,
      stores: watchlist.stores,
    } satisfies z.input<typeof FileSchema> & Record<string, unknown>,
    null,
    1,
  );
}

/** Adds the file's watchlist as a new one. */
export function importWatchlistFile(text: string): Watchlist {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw appError("WATCHLIST_FILE_INVALID", "The file is not JSON.");
  }
  const parsed = FileSchema.safeParse(raw);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw appError(
      "WATCHLIST_FILE_INVALID",
      `${issue.path.join(".") || "file"}: ${issue.message}`,
    );
  }
  return insertNew(
    parsed.data.name,
    parsed.data.stores.map((store) => ({ ...store, id: randomUUID() })),
  );
}
