import { stateCode } from "@shared/us-address";
import type { PlaceSuggestion } from "@shared/ipc-schema";
import { cached, TTL } from "../core/cache.service";
import { fetchWithResilience } from "../core/http.service";
import { geocodingCacheDays, nominatimSearchUrl } from "../core/policy.service";
import { getCacheDb } from "../../db/cache-database";

/**
 * Coordinates for a US address from Nominatim (OpenStreetMap). An
 * organisation can point the app at its own instance with the machine-wide
 * policy (`geocoding.nominatimUrl`). The public instance allows one request
 * per second; `http.service.ts` keeps to that.
 */
export const PUBLIC_NOMINATIM_URL =
  "https://nominatim.openstreetmap.org/search";

const DAY_MS = 24 * 60 * 60 * 1000;
/** An empty answer is kept a day only: the address may be added to the map. */
const EMPTY_TTL_MS = DAY_MS;
/** Every cache key that holds an address starts with this. */
const CACHE_PREFIX = "geocode:";

/** Lifetime of an answer: the policy's `cacheDays`, else 30 days. */
export function geocodeTtlMs(): number {
  const days = geocodingCacheDays();
  return days != null ? days * DAY_MS : TTL.geocode;
}

/** Deletes every cached answer; returns how many were removed. */
export function clearGeocodingCache(): number {
  return getCacheDb()
    .prepare("DELETE FROM api_cache WHERE key >= ? AND key < ?")
    .run(CACHE_PREFIX, `${CACHE_PREFIX}\uffff`).changes;
}

/**
 * Enforces the retention: removes answers that expired (the cache otherwise
 * keeps stale answers for use offline) and ones stored for longer than the
 * retention now allows. Run at start-up; returns how many were removed.
 */
export function pruneGeocodingCache(now = Date.now()): number {
  return getCacheDb()
    .prepare(
      "DELETE FROM api_cache WHERE key >= ? AND key < ? AND (expires_at < ? OR expires_at > ?)",
    )
    .run(CACHE_PREFIX, `${CACHE_PREFIX}\uffff`, now, now + geocodeTtlMs())
    .changes;
}

interface NominatimHit {
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
  category?: string;
  osm_type?: string;
  osm_id?: number;
  /** 30 is a building or shop, 26 to 27 a street, lower a town. */
  place_rank?: number;
  address?: {
    postcode?: string;
    house_number?: string;
    road?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
  };
}

function toSuggestion(hit: NominatimHit): PlaceSuggestion {
  const a = hit.address ?? {};
  const state = a.state ? stateCode(a.state) : null;
  const address = [
    [a.house_number, a.road].filter(Boolean).join(" "),
    a.city ?? a.town ?? a.village,
    [state, a.postcode].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  const exact = (hit.place_rank ?? 0) >= 30 || a.house_number != null;
  return {
    label: hit.display_name,
    lat: Number(hit.lat),
    lon: Number(hit.lon),
    ...(hit.category === "shop" && hit.name ? { name: hit.name } : {}),
    ...(address ? { address } : {}),
    state,
    ...(a.postcode ? { postcode: a.postcode } : {}),
    ...(hit.osm_type && hit.osm_id != null
      ? { osm: `${hit.osm_type}/${hit.osm_id}` }
      : {}),
    ...(exact ? {} : { approximate: true }),
  };
}

/** Hits for an address in the United States, best first. */
export async function geocode(query: string): Promise<PlaceSuggestion[]> {
  const text = query.trim().replace(/\s+/g, " ");
  if (!text) return [];
  const ttl = geocodeTtlMs();
  return cached(
    `${CACHE_PREFIX}v1:${text.toLowerCase()}`,
    ttl,
    async () => {
      const url = nominatimSearchUrl(PUBLIC_NOMINATIM_URL);
      const params = new URLSearchParams({
        format: "jsonv2",
        addressdetails: "1",
        limit: "5",
        countrycodes: "us",
        "accept-language": "en",
        q: text,
      });
      const res = await fetchWithResilience(`${url}?${params}`);
      if (!res.ok) throw new Error(`Nominatim ${res.status}`);
      return ((await res.json()) as NominatimHit[]).map(toSuggestion);
    },
    (hits) => (hits.length === 0 ? Math.min(EMPTY_TTL_MS, ttl) : ttl),
  );
}
