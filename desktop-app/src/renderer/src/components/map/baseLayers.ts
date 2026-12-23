import {
  tileBboxEpsg3857,
  type ImageryCandidate,
} from "@shared/imagery-sources";
import { naipTileTemplate } from "@shared/imagery-naip";
import { ownEntryOf, ownTileTemplate } from "@shared/imagery-own";
import { waybackTileTemplate } from "@shared/imagery-wayback";
import { isUsableTileTemplate } from "@shared/tile-template";
import type { Settings } from "@shared/types";

/**
 * The tiles behind the map. The main process lets the window load images
 * only from these servers (`shared/renderer-image-hosts.ts`).
 */
export interface BaseLayer {
  url: string;
  /** HTML of the credit line; user-entered text is escaped. */
  attribution: string;
  /** Zoom the source ends at; the map enlarges the tiles above it. */
  maxNativeZoom: number;
}

export const MAP_MAX_ZOOM = 21;

export const STREETS: BaseLayer = {
  url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
  maxNativeZoom: 19,
};

const ESRI_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false";
const ESRI_CREDIT = "&copy; Esri, Maxar, Earthstar Geographics";

/** Escapes text for Leaflet's attribution control, which renders HTML. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Leaflet fills template keys from the layer's options and calls function
 * values with the tile: this resolves the `{bbox-epsg-3857}` of a WMS
 * template. Leaflet throws on a placeholder without a value, so an own
 * template's `{time}` is left empty.
 */
export const TILE_TEMPLATE_OPTIONS = {
  "bbox-epsg-3857": (tile: { x: number; y: number; z: number }) =>
    tileBboxEpsg3857(tile.z, tile.x, tile.y).join(","),
  time: "",
};

/** The live aerial image: the user's own tile source, or Esri's. */
export function aerialLayer(settings: Settings | null): BaseLayer {
  const { imageryProvider, customTileUrl, customImagery } = settings ?? {};
  if (imageryProvider === "custom" && isUsableTileTemplate(customTileUrl))
    return {
      url: customTileUrl,
      attribution: escapeHtml(customImagery?.attribution ?? ""),
      maxNativeZoom: MAP_MAX_ZOOM,
    };
  return { url: ESRI_URL, attribution: ESRI_CREDIT, maxNativeZoom: 20 };
}

/** The tiles one image of a series was counted on; null: it has none. */
export function imageLayer(
  image: ImageryCandidate,
  settings: Settings | null,
): BaseLayer | null {
  if (image.kind === "synthetic") return null;
  const attribution = escapeHtml(image.attribution);
  if (image.wayback)
    return {
      url: waybackTileTemplate(image.wayback.release),
      attribution,
      maxNativeZoom: image.zoom,
    };
  if (image.naip)
    return {
      url: naipTileTemplate(image.naip),
      attribution,
      maxNativeZoom: image.zoom,
    };
  if (image.own) {
    const entry = ownEntryOf(image, settings?.datedImagery);
    return entry
      ? {
          url: ownTileTemplate(entry),
          attribution,
          maxNativeZoom: image.zoom,
        }
      : null;
  }
  return {
    ...aerialLayer(settings),
    maxNativeZoom: image.zoom,
    ...(attribution ? { attribution } : {}),
  };
}
