import { gunzipSync } from "node:zlib";
import { feature, featureCollection } from "@turf/helpers";
import { union } from "@turf/union";
import {
  geometryBbox,
  polygonParts,
  type LonLat,
  type Ring,
} from "@shared/boundary-geometry-utils";
import { degreesAround } from "@shared/geo";
import { lat2tile, lon2tile } from "@shared/imagery-sources";
import type { BoundaryGeometry } from "@shared/types";
import {
  pruneExpired,
  tileCacheGet,
  tileCacheSet,
  TTL,
} from "../core/cache.service";
import { fetchWithResilience, readBodyLimited } from "../core/http.service";
import { overlapSqm, ringCentroid } from "./geometry";
import { readVectorTile, type TilePoint } from "./mvt";
import type { OsmArea, OsmSurroundings } from "./osm-areas";

/**
 * Parking areas, buildings and shops from the vector tiles of the
 * OpenStreetMap Foundation (Shortbread schema), for when no Overpass server
 * answers. The tiles hold the same shapes on a grid of about half a metre,
 * but neither the type of a car park nor its number of spaces nor opening dates
 * nor object ids.
 *
 * The usage policy (operations.osmfoundation.org/policies/vector) asks for a
 * User-Agent of the app's own, a cache of at least seven days, and no
 * downloads ahead of need: only the tiles around a store in work are read.
 */

const TILES_URL = "https://vector.openstreetmap.org/shortbread_v1";
const ZOOM = 14;
const CACHE_PREFIX = "osm-vector:v1:";
/** Dense city tiles have a few hundred kilobytes. */
const MAX_TILE_BYTES = 16 * 1024 * 1024;
/**
 * Tiles repeat what lies up to 16 units beyond their edge. Anything this near
 * to an edge may be a part of something in the next tile.
 */
const EDGE_UNITS = 64;
/** Two shapes that share less than this only touch. */
const MIN_OVERLAP_SQM = 0.5;

async function loadTile(
  x: number,
  y: number,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const key = `${CACHE_PREFIX}${ZOOM}/${x}/${y}`;
  const kept = tileCacheGet(key);
  if (kept) return kept;
  const res = await fetchWithResilience(
    `${TILES_URL}/${ZOOM}/${x}/${y}.mvt`,
    { signal },
    { timeoutMs: 10_000, retries: 1 },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let bytes: Buffer = await readBodyLimited(res, MAX_TILE_BYTES);
  // Usually unpacked by the network stack already.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b)
    bytes = gunzipSync(bytes, { maxOutputLength: MAX_TILE_BYTES });
  if (bytes.length > MAX_TILE_BYTES) throw new Error("the tile is too large");
  // Only what can be read is kept: an error page is no tile.
  readVectorTile(bytes, []);
  // Right for the open sea, but a server in trouble answers like that too.
  if (bytes.length === 0) return bytes;
  pruneExpired("tile_cache", CACHE_PREFIX);
  tileCacheSet(key, bytes, TTL.osmVector);
  return bytes;
}

/** A shape of one tile, in units of the whole map at this zoom. */
interface Piece {
  tile: string;
  geometry: BoundaryGeometry;
  box: ReturnType<typeof geometryBbox>;
  /** May go on in the next tile. */
  atEdge: boolean;
}

function toLonLat([x, y]: TilePoint, extent: number): LonLat {
  const size = 2 ** ZOOM * extent;
  return [
    (x / size) * 360 - 180,
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI,
  ];
}

function signedArea(ring: readonly TilePoint[]): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i++)
    sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  return sum;
}

/** Outer rings with the holes that follow them; the first ring is an outer. */
function polygonsOf(rings: readonly TilePoint[][]): TilePoint[][][] {
  const polygons: TilePoint[][][] = [];
  let outward = 0;
  for (const ring of rings) {
    const area = signedArea(ring);
    if (area === 0) continue;
    outward ||= Math.sign(area);
    if (Math.sign(area) === outward) polygons.push([ring]);
    else polygons.at(-1)?.push(ring);
  }
  return polygons;
}

type Box = readonly [west: number, south: number, east: number, north: number];
const overlaps = (a: Box, b: Box): boolean =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

function shareGround(a: Piece, b: Piece): boolean {
  return (
    overlaps(a.box, b.box) &&
    overlapSqm(a.geometry, b.geometry) > MIN_OVERLAP_SQM
  );
}

/** Puts together what the edges of the tiles cut apart. */
function joinPieces(pieces: readonly Piece[]): BoundaryGeometry[] {
  const whole = pieces.filter((p) => !p.atEdge).map((p) => p.geometry);
  const open = pieces.filter((p) => p.atEdge);
  while (open.length > 0) {
    const group = [open.shift()!];
    try {
      for (let i = 0; i < group.length; i++)
        for (let k = open.length - 1; k >= 0; k--)
          if (open[k].tile !== group[i].tile && shareGround(group[i], open[k]))
            group.push(...open.splice(k, 1));
      const joined =
        group.length > 1
          ? union(featureCollection(group.map((p) => feature(p.geometry))))
          : null;
      if (joined) {
        whole.push(joined.geometry as BoundaryGeometry);
        continue;
      }
    } catch (error) {
      // A malformed shape: its parts stay as they are.
      console.warn("Could not join a shape across map tiles:", error);
    }
    whole.push(...group.map((p) => p.geometry));
  }
  return whole;
}

/**
 * A number for an area that has no id: the place of its centre on the grid of
 * the tiles. The same area gives the same number whichever store asks.
 */
function refOf(geometry: BoundaryGeometry): string {
  const size = 2 ** ZOOM * 4096;
  const [lon, lat] = ringCentroid(polygonParts(geometry)[0][0]);
  const phi = (lat * Math.PI) / 180;
  const x = Math.round(((lon + 180) / 360) * size);
  const y = Math.round(((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2) * size);
  return `tile/${x}${String(y).padStart(8, "0")}`;
}

/** Everything the tiles show within `radiusM` of a point; fails if blank. */
export async function tileSurroundings(
  lat: number,
  lon: number,
  radiusM: number,
  signal?: AbortSignal,
): Promise<OsmSurroundings> {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  const area: Box = [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
  const tiles: Array<[x: number, y: number]> = [];
  for (let x = lon2tile(area[0], ZOOM); x <= lon2tile(area[2], ZOOM); x++)
    for (let y = lat2tile(area[3], ZOOM); y <= lat2tile(area[1], ZOOM); y++)
      tiles.push([x, y]);
  const loaded = await Promise.all(
    tiles.map(([x, y]) => loadTile(x, y, signal)),
  );

  const parking: Piece[] = [];
  const buildings: Piece[] = [];
  const shops = new Map<string, LonLat>();
  const inArea = ([x, y]: LonLat): boolean => overlaps(area, [x, y, x, y]);
  loaded.forEach((bytes, i) => {
    const [tx, ty] = tiles[i];
    for (const layer of readVectorTile(bytes, ["sites", "buildings", "pois"])) {
      const { extent } = layer;
      const place = (point: TilePoint): LonLat =>
        toLonLat([tx * extent + point[0], ty * extent + point[1]], extent);
      const nearEdge = (rings: readonly TilePoint[][]): boolean =>
        rings[0].some((point) =>
          point.some((v) => v < EDGE_UNITS || v > extent - EDGE_UNITS),
        );
      for (const { type, tags, parts } of layer.features) {
        if (layer.name === "pois") {
          const shop = tags.shop && !["no", "vacant"].includes(`${tags.shop}`);
          const at = shop && type === "point" ? place(parts[0][0]) : null;
          // Points beyond the edge are in the next tile once more.
          if (at && inArea(at)) shops.set(at.join(), at);
          continue;
        }
        if (type !== "polygon") continue;
        if (layer.name === "sites" && tags.kind !== "parking") continue;
        const into = layer.name === "sites" ? parking : buildings;
        for (const rings of polygonsOf(parts)) {
          const coordinates = rings.map((ring): Ring => ring.map(place));
          const geometry: BoundaryGeometry = { type: "Polygon", coordinates };
          const box = geometryBbox(geometry);
          if (!overlaps(area, box)) continue;
          into.push({
            tile: `${tx}/${ty}`,
            geometry,
            box,
            atEdge: nearEdge(rings),
          });
        }
      }
    }
  });
  const areas = (pieces: Piece[], tags: OsmArea["tags"]): OsmArea[] =>
    joinPieces(pieces).map((geometry) => ({
      osm: refOf(geometry),
      tags,
      geometry,
    }));
  // Around a store there is always something. Nothing at all is no answer.
  if (parking.length + buildings.length + shops.size === 0)
    throw new Error("the tiles are empty");
  return {
    parking: areas(parking, { amenity: "parking" }),
    buildings: areas(buildings, { building: "yes" }),
    shops: [...shops.values()],
    detail: "tiles",
    retrievedOn: new Date().toISOString().slice(0, 10),
  };
}
