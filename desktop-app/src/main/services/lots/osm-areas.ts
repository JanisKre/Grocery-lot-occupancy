import { appError } from "@shared/errors";
import {
  polygonParts,
  type LonLat,
  type Ring,
} from "@shared/boundary-geometry-utils";
import type { BoundaryGeometry } from "@shared/types";
import { cacheGet, cacheSet, TTL } from "../core/cache.service";
import { untilAborted } from "../core/abort";
import { ringCentroid, ringContains } from "./geometry";
import { fetchOverpass } from "./overpass-client";

/**
 * Parking areas, buildings and shops OpenStreetMap has around a store. One lookup
 * per store serves the lot outline, the roof mask and the buildings drawn on
 * the map, and is kept for a week: Overpass asks clients not to query
 * rapidly.
 */

export type OsmTags = Record<string, string>;

export interface OsmArea {
  /** "way/123" */
  osm: string;
  tags: OsmTags;
  geometry: BoundaryGeometry;
}

export interface OsmSurroundings {
  parking: OsmArea[];
  buildings: OsmArea[];
  /** Where a shop is mapped, as a point or by its outline's centre. */
  shops: LonLat[];
  /** Shops with an opening date, as it is written on the map. */
  openings?: Array<{ osm: string; date: string }>;
  /** Day OpenStreetMap was asked. */
  retrievedOn: string;
}

/** `opening_date` is meant for shops still to open; some keep it. */
export const openingTag = (tags: OsmTags): string | undefined =>
  tags.start_date ?? tags.opening_date;

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors (ODbL 1.0)";

/** Everything with a part this near the store is fetched. */
export const SURROUNDINGS_RADIUS_M = 600;
/** Longest a store may wait for OpenStreetMap across all servers. */
const BUDGET_MS = 90_000;

interface GeometryPoint {
  lat: number;
  lon: number;
}

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  tags?: OsmTags;
  /** A node's place. */
  lat?: number;
  lon?: number;
  geometry?: GeometryPoint[];
  members?: Array<{
    type: string;
    role?: string;
    geometry?: Array<GeometryPoint | null>;
  }>;
}

export function surroundingsQuery(lat: number, lon: number): string {
  const at = `(around:${SURROUNDINGS_RADIUS_M},${lat},${lon})`;
  return [
    "[out:json][timeout:25];",
    "(",
    `  way${at}["amenity"="parking"];`,
    `  relation${at}["amenity"="parking"];`,
    `  way${at}["building"];`,
    `  relation${at}["building"];`,
    `  nwr${at}["shop"];`,
    ");",
    "out tags geom;",
  ].join("\n");
}

function toRing(points: readonly GeometryPoint[]): Ring {
  const ring: Ring = points.map((p) => [p.lon, p.lat]);
  const last = ring[ring.length - 1];
  if (ring[0][0] !== last[0] || ring[0][1] !== last[1]) ring.push([...ring[0]]);
  return ring;
}

const same = (a: GeometryPoint, b: GeometryPoint): boolean =>
  Math.abs(a.lat - b.lat) <= 1e-7 && Math.abs(a.lon - b.lon) <= 1e-7;

const isClosed = (points: readonly GeometryPoint[]): boolean =>
  points.length >= 4 && same(points[0], points[points.length - 1]);

/**
 * Chains the ways of a multipolygon role head to tail into closed rings. A
 * chain that does not close is dropped, not guessed at.
 */
export function assembleRings(
  members: OverpassElement["members"],
  role: "outer" | "inner",
): Ring[] {
  const pending = (members ?? [])
    .filter((m) => m.type === "way" && (m.role || "outer") === role)
    .map((m) => (m.geometry ?? []).filter((p): p is GeometryPoint => p != null))
    .filter((points) => points.length >= 2);
  const rings: Ring[] = [];
  while (pending.length > 0) {
    let chain = pending.shift()!;
    let extended = true;
    while (extended && !isClosed(chain)) {
      extended = false;
      for (let i = 0; i < pending.length; i++) {
        const next = pending[i];
        const reversed = [...next].reverse();
        const tail = chain[chain.length - 1];
        if (same(tail, next[0])) chain = [...chain, ...next.slice(1)];
        else if (same(tail, reversed[0]))
          chain = [...chain, ...reversed.slice(1)];
        else if (same(chain[0], next[next.length - 1]))
          chain = [...next.slice(0, -1), ...chain];
        else if (same(chain[0], next[0]))
          chain = [...reversed.slice(0, -1), ...chain];
        else continue;
        pending.splice(i, 1);
        extended = true;
        break;
      }
    }
    if (isClosed(chain)) rings.push(toRing(chain));
  }
  return rings;
}

function geometryOf(element: OverpassElement): BoundaryGeometry | null {
  if (element.type === "way") {
    const points = element.geometry ?? [];
    return isClosed(points)
      ? { type: "Polygon", coordinates: [toRing(points)] }
      : null;
  }
  const inner = assembleRings(element.members, "inner");
  const parts = assembleRings(element.members, "outer").map((outer) => [
    outer,
    ...inner.filter((hole) => ringContains(outer, hole[0])),
  ]);
  if (parts.length === 0) return null;
  return parts.length === 1
    ? { type: "Polygon", coordinates: parts[0] }
    : { type: "MultiPolygon", coordinates: parts };
}

/** Sorts an Overpass answer into parking areas and buildings. */
export function parseSurroundings(
  elements: readonly OverpassElement[],
  retrievedOn: string,
): OsmSurroundings {
  const out: OsmSurroundings = {
    parking: [],
    buildings: [],
    shops: [],
    retrievedOn,
  };
  for (const element of elements) {
    const tags = element.tags ?? {};
    // "vacant" is a shop unit without a shop.
    const isShop = Boolean(tags.shop) && !["no", "vacant"].includes(tags.shop);
    const date = isShop && openingTag(tags);
    if (date)
      (out.openings ??= []).push({
        osm: `${element.type}/${element.id}`,
        date,
      });
    if (element.type === "node") {
      if (isShop && element.lat != null && element.lon != null)
        out.shops.push([element.lon, element.lat]);
      continue;
    }
    const geometry = geometryOf(element);
    if (!geometry) continue;
    if (isShop) out.shops.push(ringCentroid(polygonParts(geometry)[0][0]));
    const area = { osm: `${element.type}/${element.id}`, tags, geometry };
    if (tags.building && tags.building !== "no") out.buildings.push(area);
    // A car park building has both tags: it is a building, and no open lot.
    else if (tags.amenity === "parking") out.parking.push(area);
  }
  return out;
}

/** A lookup several callers may wait for. */
interface Lookup {
  answer: Promise<OsmSurroundings>;
  controller: AbortController;
  callers: number;
}
const running = new Map<string, Lookup>();

function lookUp(key: string, lat: number, lon: number): Lookup {
  const controller = new AbortController();
  const answer = (async () => {
    const { elements } = await fetchOverpass<OverpassElement>(
      surroundingsQuery(lat, lon),
      { budgetMs: BUDGET_MS, signal: controller.signal },
    );
    if (!Array.isArray(elements))
      throw appError("OSM_UNAVAILABLE", "the answer holds no elements.");
    const day = new Date().toISOString().slice(0, 10);
    const found = parseSurroundings(elements, day);
    cacheSet(key, found, TTL.osmVector);
    return found;
  })();
  const lookup = { answer, controller, callers: 0 };
  const forget = (): void => {
    if (running.get(key) === lookup) running.delete(key);
  };
  answer.then(forget, forget);
  running.set(key, lookup);
  return lookup;
}

/**
 * What OpenStreetMap has around a point. Fails with OSM_UNAVAILABLE when no
 * server answers, which is not the same as nothing being mapped and is never
 * stored. `signal` ends this caller's wait; the request itself ends when
 * nobody waits for it any more. `fresh`: passes over the kept answer.
 */
export async function osmSurroundings(
  lat: number,
  lon: number,
  signal?: AbortSignal,
  fresh = false,
): Promise<OsmSurroundings> {
  signal?.throwIfAborted();
  const key = `osm-areas:v2:${lat.toFixed(5)},${lon.toFixed(5)}`;
  const cached = fresh ? null : cacheGet<OsmSurroundings>(key);
  if (cached) return cached;
  const lookup = running.get(key) ?? lookUp(key, lat, lon);
  lookup.callers++;
  if (!signal) return lookup.answer;
  try {
    return await untilAborted(lookup.answer, signal);
  } catch (error) {
    if (signal.aborted && --lookup.callers === 0) {
      running.delete(key);
      lookup.controller.abort();
    }
    throw error;
  }
}
