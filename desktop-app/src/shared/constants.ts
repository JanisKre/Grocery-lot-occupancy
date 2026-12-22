/** Shared domain constants (main + renderer). */

import { fillTileTemplate } from "./imagery-sources";
import { validateTileTemplate } from "./tile-template";

export const APP_NAME = "Grocery Lot Occupancy";

/** The documentation in the app's repository (English). */
export const DOCS_URL =
  "https://github.com/JanisKre/Grocery-lot-occupancy/blob/main/docs/";

/** A documentation page: a file name in docs/ with an optional anchor. */
export function docsUrl(page: string): string {
  const [name, anchor] = page.split("#");
  const url = new URL(`${name}.md`, DOCS_URL);
  if (anchor) url.hash = anchor;
  return url.href;
}

// --- Watchlist files ----------------------------------------------------------

/** Extension of an exported watchlist (JSON). */
export const WATCHLIST_FILE_EXTENSION = "glo";

// --- Detection / tiles (main process only, but centralized here) ----------

// Sliding windows are the model's input size (from its manifest). 30% overlap
// (192 px of a 640 px window at 0.10 m/px) already exceeds the longest
// plausible vehicle (VEHICLE_MAX_LENGTH_M, 16 m = 160 px), so every vehicle is fully
// inside at least one window; seam duplicates are merged by NMS. windowStride
// raises the overlap for small model inputs where 30% would be too little.
export const DETECTION_WINDOW_OVERLAP = 0.3;
// 20 ≈ 0.11–0.13 m/pixel at US latitudes. In a full row vehicles stand only
// 1-2 pixels apart at zoom 19, which starves the model of separable edges
// and under-counts. tiles.service falls back one zoom level where no imagery
// this sharp is published.
export const DETECTION_ZOOM = 20;
export const DETECTION_CONFIDENCE = 0.22;
export const TILE_SIZE = 256;

// Real-world vehicle size sanity bounds (meters), used to reject
// implausible detection boxes. Deliberately expressed in meters rather than
// model-input pixels so the check stays correct regardless of capture zoom,
// crop size, or letterboxing — a fixed pixel threshold silently miscalibrates
// whenever any of those change (e.g. it used to reject real buses once
// DETECTION_ZOOM increased, since the same real-world length then covers
// more pixels).
export const VEHICLE_MIN_WIDTH_M = 1.2;
export const VEHICLE_MAX_LENGTH_M = 16;
export const VEHICLE_MAX_ASPECT_RATIO = 5;

/**
 * Esri World Imagery — tile order is z/y/x. `blankTile=false` makes Esri
 * answer 404 where a zoom level has no imagery; by default it serves a gray
 * "Map data not yet available" JPEG with status 200, which the mosaic would
 * count as valid imagery and the detector would run on.
 */
export function buildEsriTileUrl(z: number, y: number, x: number): string {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?blankTile=false`;
}

/**
 * Tile URL of the live image: the own source when a usable template is set,
 * else Esri. The template takes {z}/{x}/{y} or, for plain WMS GetMap URLs,
 * {bbox-epsg-3857} (JOSM/iD convention).
 */
export function buildTileUrl(
  customTemplate: string | undefined,
  z: number,
  y: number,
  x: number,
): string {
  const custom = customTemplate ? validateTileTemplate(customTemplate) : null;
  return custom?.ok
    ? fillTileTemplate(custom.template, z, x, y)
    : buildEsriTileUrl(z, y, x);
}

/**
 * Attribute the page sets on the one card a picture is taken of
 * (`view:capture`), and removes afterwards.
 */
export const PICTURE_ATTRIBUTE = "data-picture";
