import { NAIP_HOST } from "./imagery-naip";
import { WAYBACK_HOST } from "./imagery-wayback";
import { isUsableTileTemplate } from "./tile-template";

/**
 * The servers the app window may load images from. The window's Content
 * Security Policy has to allow `img-src https:` because the user can add an
 * own tile server; on its own that would let injected markup send data
 * anywhere as an image URL. The main process therefore lets a window
 * request through only to these hosts (`session.webRequest` in index.ts):
 * the basemaps, the Esri Wayback archive, NAIP and the user's own tile
 * templates.
 */

/** Basemap tile servers (renderer `components/map/baseLayers.ts`), matched exactly. */
export const BASEMAP_IMAGE_HOSTS = [
  "server.arcgisonline.com",
  "services.arcgisonline.com",
  WAYBACK_HOST,
  NAIP_HOST,
] as const;

/** Tile servers with `{s}` subdomains (a., b., c.), matched by suffix. */
export const BASEMAP_IMAGE_HOST_SUFFIXES = [
  "tile.openstreetmap.org",
  "tile.opentopomap.org",
] as const;

function hostOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

const STATIC_HOSTS: ReadonlySet<string> = new Set(BASEMAP_IMAGE_HOSTS);

/** The host of the user's own tile template, if it is a usable one. */
export function customTemplateHost(template: unknown): string | null {
  if (!isUsableTileTemplate(template)) return null;
  // Placeholders sit in path and query only (validateTileTemplate).
  const authority = /^https:\/\/([^/?#]+)/i.exec(template)?.[1];
  return authority ? hostOf(`https://${authority}/`) : null;
}

/** The hosts of the user's own tile source and own dated images. */
export function ownImageHosts(settings: {
  customTileUrl?: string;
  datedImagery?: ReadonlyArray<{ url: string }>;
}): string[] {
  const templates = [
    settings.customTileUrl,
    ...(settings.datedImagery ?? []).map((entry) => entry.url),
  ];
  return [
    ...new Set(templates.flatMap((url) => customTemplateHost(url) ?? [])),
  ];
}

/**
 * Whether the window may load `rawUrl`. `data:`, `blob:` and the app's own
 * scheme are always fine; other http(s) URLs only to the hosts above or to
 * `extraHosts` (the custom tile server, the policy's hosts), all over
 * https; `devHost` is the dev server of an unpackaged run.
 */
export function isAllowedRendererImageUrl(
  rawUrl: string,
  extraHosts: readonly string[] = [],
  devHost: string | null = null,
): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return true;
  const host = url.hostname.toLowerCase();
  // The dev server of an unpackaged run: plain http and its reload socket.
  if (devHost !== null && host === devHost) return true;
  // Everything else is an image over https, never a socket or plain http.
  if (url.protocol !== "https:") return false;
  if (extraHosts.includes(host)) return true;
  if (STATIC_HOSTS.has(host)) return true;
  return BASEMAP_IMAGE_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}
