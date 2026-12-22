import { stateCode } from "@shared/us-address";
import type { PlaceSuggestion } from "@shared/ipc-schema";
import {
  fetchWithResilience,
  HttpRequestError,
  ProxyAuthError,
} from "../core/http.service";
import { photonApiUrl } from "../core/policy.service";

/**
 * Shops and addresses while typing, from Photon (OpenStreetMap data): one
 * query for shops, one for everything.
 *
 * Photon is a shared public service that throttles and may refuse a
 * client's address for a while. Answers are therefore cached, a failed
 * request is not retried (the next keystroke asks again), and after a
 * failure Photon is left alone for a cooldown.
 */

/** The public instance; the policy (`geocoding.photonUrl`) can replace it. */
export const PUBLIC_PHOTON_URL = "https://photon.komoot.io/api";

/** Middle of the contiguous states, for a search without a map position. */
const DEFAULT_BIAS = { lat: 39.8, lon: -98.6, zoom: 4 };
/** Alaska to Puerto Rico. */
const US_BBOX = "-180,17,-64,72";
const US_CODES = new Set(["US", "PR", "VI"]);
const LIMIT = 8;
/** Suggestions must stay snappy; a slow Photon is treated as unavailable. */
const TIMEOUT_MS = 6_000;
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 200;
/** Pause after a failure; a Retry-After header may ask for longer. */
const COOLDOWN_MS = 2 * 60_000;
const COOLDOWN_MAX_MS = 15 * 60_000;

export interface SearchBias {
  lat: number;
  lon: number;
  zoom?: number;
}

export interface PlacesResult {
  suggestions: PlaceSuggestion[];
  /** Photon could not be asked. */
  unavailable: boolean;
  /** … because the proxy sign-in is missing. */
  proxySignInMissing: boolean;
}

interface PhotonProps {
  osm_id?: number;
  osm_type?: string;
  osm_key?: string;
  /** "house" for buildings and shops, "street", "city" … */
  type?: string;
  name?: string;
  housenumber?: string;
  street?: string;
  postcode?: string;
  city?: string;
  county?: string;
  state?: string;
  countrycode?: string;
}

const cache = new Map<string, { at: number; hits: PlaceSuggestion[] }>();
let pausedUntil = 0;

/** Clears cache and cooldown (tests). */
export function resetPhotonState(): void {
  cache.clear();
  pausedUntil = 0;
}

const OSM_TYPES: Record<string, string> = {
  N: "node",
  W: "way",
  R: "relation",
};

function toSuggestion(
  p: PhotonProps,
  [lon, lat]: [number, number],
): PlaceSuggestion {
  const state = p.state ? stateCode(p.state) : null;
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const address = [
    street,
    p.city ?? p.county,
    [state ?? p.state, p.postcode].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  const name = p.name && p.name !== p.street ? p.name : null;
  const osmType = OSM_TYPES[p.osm_type ?? ""];
  return {
    label:
      [name, address].filter(Boolean).join(", ") ||
      `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
    lat,
    lon,
    ...(name && p.osm_key === "shop" ? { name } : {}),
    ...(address ? { address } : {}),
    state,
    ...(p.postcode ? { postcode: p.postcode } : {}),
    ...(osmType && p.osm_id != null ? { osm: `${osmType}/${p.osm_id}` } : {}),
    ...(p.type === "house" ? {} : { approximate: true }),
  };
}

function retryAfterMs(res: Response): number | null {
  const header = res.headers.get("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

function pause(ms: number): void {
  pausedUntil = Math.max(
    pausedUntil,
    Date.now() + Math.min(COOLDOWN_MAX_MS, ms),
  );
}

/**
 * One query, from the cache when possible. Failures that say "leave me
 * alone" (no connection, timeout, 403, 429, 5xx) start the cooldown; a 400
 * for a single odd query does not.
 */
async function search(
  query: string,
  bias: Required<SearchBias>,
  tag?: string,
): Promise<PlaceSuggestion[]> {
  const params = new URLSearchParams({
    q: query,
    lang: "en",
    limit: String(LIMIT),
    bbox: US_BBOX,
    lat: bias.lat.toFixed(2),
    lon: bias.lon.toFixed(2),
    zoom: String(bias.zoom),
    ...(tag ? { osm_tag: tag } : {}),
  });
  const key = params.toString();
  const known = cache.get(key);
  if (known && Date.now() - known.at < CACHE_TTL_MS) return known.hits;
  if (Date.now() < pausedUntil)
    throw new HttpRequestError("Photon is paused after a failure");

  let res: Response;
  try {
    res = await fetchWithResilience(
      `${photonApiUrl(PUBLIC_PHOTON_URL)}?${key}`,
      {},
      { retries: 0, timeoutMs: TIMEOUT_MS },
    );
  } catch (err) {
    pause(COOLDOWN_MS);
    throw err;
  }
  if (!res.ok) {
    if (res.status === 403 || res.status === 429 || res.status >= 500)
      pause(retryAfterMs(res) ?? COOLDOWN_MS);
    throw new HttpRequestError(`Photon ${res.status}`, { status: res.status });
  }
  const data = (await res.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: PhotonProps;
    }>;
  };
  const hits = (data.features ?? []).flatMap(({ geometry, properties }) =>
    geometry?.coordinates &&
    properties &&
    US_CODES.has(properties.countrycode ?? "US")
      ? [toSuggestion(properties, geometry.coordinates)]
      : [],
  );
  cache.delete(key);
  cache.set(key, { at: Date.now(), hits });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return hits;
}

/** Shops first, then addresses and places; each place once. */
export async function placesAutocomplete(
  query: string,
  near?: SearchBias,
): Promise<PlacesResult> {
  const text = query.trim().replace(/\s+/g, " ");
  // Closer than city level would hide the right store one town over.
  const bias = near
    ? {
        lat: near.lat,
        lon: near.lon,
        zoom: Math.min(12, Math.max(4, Math.round(near.zoom ?? 10))),
      }
    : DEFAULT_BIAS;
  // Someone typing a house number wants the address, not a shop.
  const isAddress = /^\d+\s/.test(text);
  const [shops, all] = await Promise.allSettled([
    isAddress ? Promise.resolve([]) : search(text, bias, "shop"),
    search(text, bias),
  ]);
  const unavailable =
    all.status === "rejected" && (shops.status === "rejected" || isAddress);
  const seen = new Set<string>();
  const suggestions = [shops, all]
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((hit) => {
      const key = hit.osm ?? hit.label;
      return !seen.has(key) && seen.add(key);
    });
  return {
    suggestions,
    unavailable,
    proxySignInMissing:
      all.status === "rejected" && all.reason instanceof ProxyAuthError,
  };
}
