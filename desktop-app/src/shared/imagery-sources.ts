import { z } from "zod";
import { ImageryMetadataSchema } from "./imagery-metadata";

/**
 * The aerial and satellite images a lot is seen and counted on: Esri World
 * Imagery as it is today, its archive (Wayback, see imagery-wayback.ts), an
 * own tile source from the settings, and the drawn scenes of the synthetic
 * example. Methodology and limitations: docs/imagery-sources.md.
 */

// --- Tile geometry ----------------------------------------------------------

const EARTH_HALF_CIRCUMFERENCE = Math.PI * 6378137;

/** XYZ (Web Mercator) tile column containing a longitude. */
export function lon2tile(lon: number, zoom: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** zoom);
}

/** XYZ (Web Mercator) tile row containing a latitude (row 0 is north). */
export function lat2tile(lat: number, zoom: number): number {
  return Math.floor(
    ((1 -
      Math.log(
        Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180),
      ) /
        Math.PI) /
      2) *
      2 ** zoom,
  );
}

/** Web Mercator (EPSG:3857) bounds of an XYZ tile: [minX, minY, maxX, maxY]. */
export function tileBboxEpsg3857(
  z: number,
  x: number,
  y: number,
): [number, number, number, number] {
  const size = (2 * EARTH_HALF_CIRCUMFERENCE) / 2 ** z;
  const minX = -EARTH_HALF_CIRCUMFERENCE + x * size;
  const maxY = EARTH_HALF_CIRCUMFERENCE - y * size;
  return [minX, maxY - size, minX + size, maxY];
}

/** Fills {z}/{x}/{y} and {bbox-epsg-3857} in a tile template. */
export function fillTileTemplate(
  template: string,
  z: number,
  x: number,
  y: number,
): string {
  return template
    .replaceAll("{z}", String(z))
    .replaceAll("{x}", String(x))
    .replaceAll("{y}", String(y))
    .replaceAll("{bbox-epsg-3857}", tileBboxEpsg3857(z, x, y).join(","));
}

// --- Images -----------------------------------------------------------------

export const ImageryCandidateSchema = z.object({
  /** Stable id, e.g. "esri:z19", "wayback:13161:z20" or "custom". */
  id: z.string().max(200),
  kind: z.enum(["esri", "esri-wayback", "custom", "synthetic"]),
  label: z.string().max(200),
  /** Capture date, "YYYY-MM-DD"; null when the source states none. */
  capturedAt: z.string().nullable(),
  /** Where `capturedAt` comes from. */
  dateSource: z.enum([
    "esri-metadata",
    "esri-wayback-metadata",
    "synthetic",
    "none",
  ]),
  /**
   * First day this image is known to have been public, "YYYY-MM-DD": the
   * oldest archive version that shows it. Null when that is not known; it
   * then never counts as known before a report.
   */
  publishedAt: z.string().nullable(),
  /** Ground resolution, metres per pixel. */
  resolutionM: z.number().nullable(),
  /** Zoom level the imagery is captured/displayed at. */
  zoom: z.number().int(),
  attribution: z.string().max(500),
  /** Full Esri record for Esri images. */
  esri: ImageryMetadataSchema.optional(),
  /** Archived World Imagery version, for `esri-wayback` images. */
  wayback: z
    .object({
      release: z.number().int().positive(),
      /** ISO date Esri published this version of the basemap. */
      publishedAt: z.string(),
    })
    .optional(),
});
export type ImageryCandidate = z.infer<typeof ImageryCandidateSchema>;

/** Finest resolution the vehicle detector is trained on without upsampling. */
export const DETECTION_MAX_RESOLUTION_M = 0.25;

/** Label of the custom tile source when the user gave it no name. */
export const CUSTOM_IMAGERY_LABEL = "Custom WMS/XYZ";

/**
 * The custom tile source as a candidate. Name, attribution and resolution
 * are the user's statements from the settings; a tile service publishes none
 * of them, and no capture date either.
 */
export function customImageryCandidate(
  stated:
    { name?: string; attribution?: string; resolutionM?: number } | undefined,
  zoom: number,
): ImageryCandidate {
  return {
    id: "custom",
    kind: "custom",
    label: stated?.name ?? CUSTOM_IMAGERY_LABEL,
    capturedAt: null,
    dateSource: "none",
    publishedAt: null,
    resolutionM: stated?.resolutionM ?? null,
    zoom,
    attribution: stated?.attribution ?? "",
  };
}

/**
 * Whether counts on the image may be used for feasibility work and piloting
 * only and must not be published: Esri's terms on automated counting are
 * not settled. Exports leave such counts out unless asked for.
 */
export function isPilotOnly(image: Pick<ImageryCandidate, "kind">): boolean {
  return image.kind === "esri" || image.kind === "esri-wayback";
}

// --- What the map shows -------------------------------------------------------

/** Why the own tile source has no image at a place. */
export const OwnSourceGapSchema = z.enum([
  /** One flat colour: outside the coverage (or below a scale limit). */
  "blank",
  "unreachable",
  "http-error",
  "not-an-image",
]);
export type OwnSourceGap = z.infer<typeof OwnSourceGapSchema>;

/** The live image at a point and zoom. */
export const ImagerySelectionSchema = z.object({
  image: ImageryCandidateSchema,
  /** The own tile source is chosen but has no image here: Esri is shown. */
  fallbackFrom: z
    .object({ label: z.string(), gap: OwnSourceGapSchema })
    .optional(),
});
export type ImagerySelection = z.infer<typeof ImagerySelectionSchema>;

export const ImageryViewRequestSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  zoom: z.number().int().min(0).max(23),
});
