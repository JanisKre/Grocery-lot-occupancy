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
import { tileSurroundings } from "./vector-tiles";

/**
 * Parking areas, buildings and shops OpenStreetMap has around a store. One lookup
 * per store serves the lot outline, the roof mask and the buildings drawn on
 * the map, and is kept for a week: Overpass asks clients not to query
 * rapidly. Where no Overpass server answers soon, the vector tiles of the
 * OpenStreetMap Foundation do (vector-tiles.ts).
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
  /** Single parking spaces, or rows of them: the centre and how many. */
  spaces?: Array<{ at: LonLat; count: number }>;
  /** Shops with an opening date, as it is written on the map. */
  openings?: Array<{ osm: string; date: string }>;
  /**
   * "tiles": read from the vector tiles, without the type of a car park,
   * parking spaces, opening dates and object ids. Absent: the full data.
   */
  detail?: "tiles";
  /** Day OpenStreetMap was asked. */
  retrievedOn: string;
}

/** `opening_date` is meant for shops still to open; some keep it. */
export const openingTag = (tags: OsmTags): string | undefined =>
  tags.start_date ?? tags.opening_date;

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors (ODbL 1.0)";

/** Everything with a part this near the store is fetched. */
export const SURROUNDINGS_RADIUS_M = 600;
/** Longest a store waits for the Overpass servers together, and for one. */
const BUDGET_MS = 10_000;
const ATTEMPT_MS = 5_000;
/** Nobody asks Overpass again for so long after no server answered. */
const OVERPASS_PAUSE_MS = 10 * 60_000;
/** Kept shorter than a full answer: Overpass may know more tomorrow. */
const TILES_TTL_MS = 24 * 60 * 60_000;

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
  /** The place of a way or relation asked for without its shape. */
  center?: GeometryPoint;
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
    // Without shapes: a large lot has a thousand of them.
    `nwr${at}["amenity"="parking_space"];`,
    "out tags center;",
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

/** A tag that is a plain number above 0; "yes" or "~50" is none. */
export function spacesTag(tags: OsmTags): number | null {
  return /^[1-9]\d{0,4}$/.test(tags.capacity ?? "")
    ? Number(tags.capacity)
    : null;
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
    if (tags.amenity === "parking_space") {
      const { lat, lon } = element.center ?? element;
      if (lat != null && lon != null)
        (out.spaces ??= []).push({
          at: [lon, lat],
          count: spacesTag(tags) ?? 1,
        });
      continue;
    }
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

let overpassPausedUntil = 0;

/** Test seam. */
export function resetOverpassPause(): void {
  overpassPausedUntil = 0;
}

/** Null: no Overpass server answered in time, or they are being left alone. */
async function askOverpass(
  lat: number,
  lon: number,
  signal: AbortSignal,
): Promise<OsmSurroundings | null> {
  if (Date.now() < overpassPausedUntil) return null;
  try {
    const { elements } = await fetchOverpass<OverpassElement>(
      surroundingsQuery(lat, lon),
      { budgetMs: BUDGET_MS, attemptMs: ATTEMPT_MS, signal },
    );
    return parseSurroundings(elements, new Date().toISOString().slice(0, 10));
  } catch {
    // The client has logged each server's failure.
    signal.throwIfAborted();
    overpassPausedUntil = Date.now() + OVERPASS_PAUSE_MS;
    return null;
  }
}

function lookUp(key: string, lat: number, lon: number): Lookup {
  const controller = new AbortController();
  const { signal } = controller;
  const answer = (async () => {
    const full = await askOverpass(lat, lon, signal);
    if (full) {
      cacheSet(key, full, TTL.osmVector);
      return full;
    }
    try {
      const found = await tileSurroundings(
        lat,
        lon,
        SURROUNDINGS_RADIUS_M,
        signal,
      );
      cacheSet(key, found, TILES_TTL_MS);
      return found;
    } catch (error) {
      signal.throwIfAborted();
      const why = error instanceof Error ? error.message : String(error);
      throw appError(
        "OSM_UNAVAILABLE",
        `neither an Overpass server nor the vector tiles answered (${why}).`,
      );
    }
  })();
  const lookup = { answer, controller, callers: 0 };
  const forget = (): void => {
    if (running.get(key) === lookup) running.delete(key);
  };
  answer.then(forget, forget);
  running.set(key, lookup);
  return lookup;
}

const keyOf = (lat: number, lon: number): string =>
  `osm-areas:v3:${lat.toFixed(5)},${lon.toFixed(5)}`;

/** The answer kept for a point; null: a server would have to be asked. */
export function keptSurroundings(
  lat: number,
  lon: number,
): OsmSurroundings | null {
  return cacheGet<OsmSurroundings>(keyOf(lat, lon)) ?? null;
}

/** Whether the answer for a point is kept, so that no server is asked. */
export function surroundingsKept(lat: number, lon: number): boolean {
  return keptSurroundings(lat, lon) != null;
}

/**
 * What OpenStreetMap has around a point. Fails with OSM_UNAVAILABLE when
 * neither Overpass nor the vector tiles answer, which is not the same as
 * nothing being mapped and is never stored. `signal` ends this caller's wait; the request itself ends when
 * nobody waits for it any more. `fresh`: passes over the kept answer.
 */
export async function osmSurroundings(
  lat: number,
  lon: number,
  signal?: AbortSignal,
  fresh = false,
): Promise<OsmSurroundings> {
  signal?.throwIfAborted();
  const key = keyOf(lat, lon);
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
