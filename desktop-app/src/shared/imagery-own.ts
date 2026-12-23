import { z } from "zod";
import { SOURCE_CLASSES } from "./imagery-class";
import { nativeZoom, type ImageryCandidate } from "./imagery-sources";
import {
  TILE_TEMPLATE_MAX_LENGTH,
  isUsableTileTemplate,
} from "./tile-template";
import { IsoDaySchema, TimestampSchema } from "./types/geometry";

/**
 * The user's own dated images: purchased scenes or public orthophotos behind
 * a WMS or XYZ address. A tile service says neither when its pictures were
 * taken nor what may be done with them, so the user states it, once per
 * capture day, and every count carries the statement.
 */

function isRealDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day
  );
}

export const DatedImagerySchema = z.object({
  /** XYZ or WMS template; `{time}` becomes the capture day. */
  url: z.string().max(TILE_TEMPLATE_MAX_LENGTH).refine(isUsableTileTemplate),
  /** The day of the flight or pass, not of publication. */
  capturedAt: IsoDaySchema.refine(isRealDay),
  name: z.string().trim().min(1).max(80),
  /** Who took it, e.g. "Vexcel": tells the same capture in the archive. */
  vendor: z.string().trim().min(1).max(80).optional(),
  sourceClass: z.enum(SOURCE_CLASSES),
  /** Native ground resolution, metres per pixel. */
  resolutionM: z.number().positive().max(100),
  attribution: z.string().trim().min(1).max(200).optional(),
  /** Licence or contract the images are used under. */
  licence: z.string().trim().min(1).max(300),
  /** The licence allows automated counting and publishing the counts. */
  countingAllowed: z.boolean(),
  /** When it was entered: stores looked up before are looked up again. */
  addedAt: TimestampSchema,
});
export type DatedImagery = z.infer<typeof DatedImagerySchema>;

export const DATED_IMAGERY_MAX = 50;
export const DatedImageryListSchema = z
  .array(DatedImagerySchema)
  .max(DATED_IMAGERY_MAX);

/** FNV-1a, to tell addresses apart; no secret depends on it. */
function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

/** Address and day make an image; everything else is said about it. */
export function ownImageId({
  url,
  capturedAt,
}: Pick<DatedImagery, "url" | "capturedAt">): string {
  return `own:${capturedAt}:${shortHash(url)}`;
}

/** The tile template of an entry with its day filled in. */
export function ownTileTemplate({
  url,
  capturedAt,
}: Pick<DatedImagery, "url" | "capturedAt">): string {
  return url.replaceAll("{time}", capturedAt);
}

export function ownImageCandidate(
  entry: DatedImagery,
  lat: number,
): ImageryCandidate {
  return {
    id: ownImageId(entry),
    kind: "custom",
    label: entry.name,
    capturedAt: entry.capturedAt,
    dateSource: "stated",
    // Not stated, so the image never counts as known before a report.
    publishedAt: null,
    resolutionM: entry.resolutionM,
    zoom: nativeZoom(entry.resolutionM, lat),
    attribution: entry.attribution ?? "",
    licence: entry.licence,
    own: {
      vendor: entry.vendor ?? null,
      sourceClass: entry.sourceClass,
      countingAllowed: entry.countingAllowed,
    },
  };
}

/** The entry of the settings an image comes from; null: it was removed. */
export function ownEntryOf(
  image: Pick<ImageryCandidate, "id">,
  entries: readonly DatedImagery[] | undefined,
): DatedImagery | null {
  return entries?.find((entry) => ownImageId(entry) === image.id) ?? null;
}
