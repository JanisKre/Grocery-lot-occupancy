import { buildEsriTileUrl, buildTileUrl } from "@shared/constants";
import {
  customImageryCandidate,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import { buildWaybackTileUrl } from "@shared/imagery-wayback";
import { isUsableTileTemplate } from "@shared/tile-template";
import { cacheKeyFragment } from "../core/cache.service";
import { getSettings } from "../core/settings.service";
import { customImageryCoverage } from "./custom-imagery.service";
import { getEsriImageryMetadata } from "./imagery-metadata.service";

/**
 * The live image at a place: the own tile source from the settings where it
 * has one, else Esri World Imagery; and how the tiles of an image are
 * fetched.
 */

const ESRI_ATTRIBUTION = "© Esri World Imagery";

export async function esriCandidate(
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImageryCandidate> {
  const meta = await getEsriImageryMetadata(lat, lon, zoom);
  return {
    id: `esri:z${zoom}`,
    kind: "esri",
    label: meta.collection
      ? `Esri World Imagery (${meta.collection})`
      : "Esri World Imagery",
    capturedAt: meta.capturedAt,
    dateSource: meta.capturedAt ? "esri-metadata" : "none",
    // The live basemap does not say since when it has shown this image.
    publishedAt: null,
    resolutionM: meta.resolutionM,
    zoom,
    attribution: meta.source
      ? `${ESRI_ATTRIBUTION}, ${meta.source}`
      : ESRI_ATTRIBUTION,
    esri: meta,
  };
}

/**
 * The image drawn at a map centre and zoom. The own source is used where it
 * has an image there; elsewhere Esri is, and `fallbackFrom` says why.
 */
export async function selectImageryForView(
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImagerySelection> {
  const { customTileUrl, customImagery } = getSettings();
  if (!isUsableTileTemplate(customTileUrl))
    return { image: await esriCandidate(lat, lon, zoom) };
  const own = customImageryCandidate(customImagery, zoom);
  const coverage = await customImageryCoverage(lat, lon, zoom);
  if (coverage === "ok") return { image: own };
  return {
    image: await esriCandidate(lat, lon, zoom),
    fallbackFrom: { label: own.label, gap: coverage },
  };
}

/** How the main process fetches the tiles of an image. */
export interface TileSource {
  /** Part of the tile cache key; must change whenever the imagery would. */
  cacheId: string;
  url: (z: number, y: number, x: number) => string;
  /**
   * The user typed this server into the settings: fetched with the
   * address check, without redirects and capped (custom-tile-fetch.ts).
   */
  userConfigured?: true;
}

export function tileSourceForCandidate(
  candidate: ImageryCandidate,
): TileSource {
  switch (candidate.kind) {
    case "esri":
      return { cacheId: "esri", url: buildEsriTileUrl };
    case "esri-wayback": {
      const release = candidate.wayback?.release;
      if (release == null) break;
      return {
        cacheId: `wayback:${release}`,
        url: (z, y, x) => buildWaybackTileUrl(release, z, y, x),
      };
    }
    case "custom": {
      const template = getSettings().customTileUrl;
      if (!template || !isUsableTileTemplate(template)) break;
      return {
        cacheId: `custom:${cacheKeyFragment(template)}`,
        url: (z, y, x) => buildTileUrl(template, z, y, x),
        userConfigured: true,
      };
    }
  }
  // Never another source in its place: the count would carry a wrong label.
  throw new Error(`The image ${candidate.id} has no tiles to load`);
}
