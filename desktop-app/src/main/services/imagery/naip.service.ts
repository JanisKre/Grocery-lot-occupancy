import {
  bboxAround,
  buildNaipCatalogueUrl,
  parseNaipCatalogue,
} from "@shared/imagery-naip";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { cached } from "../core/cache.service";
import { fetchWithResilience, readTextLimited } from "../core/http.service";

/** The NAIP flights that show a lot, from the catalogue of the USGS. */

const CATALOGUE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** The service took 28 s for one answer on 23 December 2026. */
const CATALOGUE_TIMEOUT_MS = 60_000;
const CATALOGUE_MAX_BYTES = 2 * 1024 * 1024;
/** Requests under way that several callers may wait for. */
const running = new Map<string, Promise<ImageryCandidate[]>>();

/** Newest first; empty where none covers the lot (outside the 48 states). */
export function naipImages(
  lat: number,
  lon: number,
  radiusM: number,
): Promise<ImageryCandidate[]> {
  const key = `naip:v1:${lat.toFixed(5)},${lon.toFixed(5)}:${radiusM}`;
  const known = running.get(key);
  if (known) return known;
  const request = cached(key, CATALOGUE_TTL_MS, async () => {
    const bbox = bboxAround(lat, lon, radiusM);
    const res = await fetchWithResilience(
      buildNaipCatalogueUrl(bbox),
      {},
      { timeoutMs: CATALOGUE_TIMEOUT_MS, retries: 1, retryTimeouts: false },
    );
    if (!res.ok) throw new Error(`NAIP catalogue ${res.status}`);
    // The service reports errors with status 200; the parser refuses them.
    const text = await readTextLimited(res, CATALOGUE_MAX_BYTES);
    return parseNaipCatalogue(JSON.parse(text), bbox, lat);
  }).finally(() => running.delete(key));
  running.set(key, request);
  return request;
}
