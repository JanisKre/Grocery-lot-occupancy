import { outerRings } from "@shared/boundary-geometry-utils";
import { DETECTION_ZOOM, TILE_SIZE } from "@shared/constants";
import {
  degreesAround,
  METRES_PER_DEGREE,
  metresPerDegreeLon,
} from "@shared/geo";
import {
  lat2tile,
  lon2tile,
  tileBboxEpsg3857,
  type ImageryCandidate,
} from "@shared/imagery-sources";
import type { BoundaryGeometry } from "@shared/types";
import {
  pruneExpired,
  tileCacheDelete,
  tileCacheGet,
  tileCacheSet,
  trimCacheToSize,
} from "../core/cache.service";
import { fetchWithResilience, readBodyLimited } from "../core/http.service";
import { reclaimCacheSpace } from "../../db/cache-database";
import { fetchCustomTile } from "./custom-tile-fetch";
import { openTileImage } from "./tile-image";
import {
  tileSourceForCandidate,
  type TileSource,
} from "./imagery-source.service";

/**
 * Captures the image of a lot: loads the tiles around the store, decodes them
 * and joins them into one RGBA picture with its position, so the detector
 * can turn pixels into coordinates.
 */

/** Larger than any real tile; a bigger answer is refused while it streams. */
const TILE_MAX_BYTES = 8 * 1024 * 1024;

// --- Tile math (Web Mercator) ---------------------------------------

function tile2lon(x: number, zoom: number): number {
  return (x / 2 ** zoom) * 360 - 180;
}
function tile2lat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

const TILE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days
/**
 * Esri's live mosaic changes without notice, and its capture date is
 * re-read after `TTL.imageryMetadata` (7 days). Its tiles expire with it,
 * so a stored image never sits next to a newer date. Archived versions are
 * fixed and keep 30 days.
 */
const LIVE_ESRI_TILE_TTL = 7 * 24 * 60 * 60 * 1000;

/**
 * Upper bound of the tile cache in the cache database (tile bytes). Beyond it
 * the entries closest to expiry go first.
 */
export const TILE_CACHE_MAX_BYTES = 1_500 * 1024 * 1024;
const TILE_PRUNE_PAUSE_MS = 250;

/**
 * Removes expired imagery tiles in small batches. Tiles are by far the
 * largest cache entries and an expired one is never read again.
 */
export function pruneExpiredTiles(): void {
  let removed: number;
  try {
    removed = pruneExpired("tile_cache", "tile:");
  } catch (error) {
    console.warn("Pruning expired imagery tiles failed:", error);
    return;
  }
  if (removed > 0) {
    setTimeout(pruneExpiredTiles, TILE_PRUNE_PAUSE_MS).unref();
    return;
  }
  // Expired ones are gone: keep the rest under the size bound.
  let trimmed: number;
  try {
    trimmed = trimCacheToSize("tile_cache", "tile:", TILE_CACHE_MAX_BYTES);
  } catch (error) {
    console.warn("Trimming the imagery tile cache failed:", error);
    return;
  }
  if (trimmed > 0) {
    setTimeout(pruneExpiredTiles, TILE_PRUNE_PAUSE_MS).unref();
    return;
  }
  // Done: give the freed pages back, so the file shrinks with the cache.
  try {
    reclaimCacheSpace();
  } catch (error) {
    console.warn("Shrinking the cache file failed:", error);
  }
}

/** One tile as raw RGB, from the cache where possible; null: none loaded. */
async function loadTileRgb(
  z: number,
  y: number,
  x: number,
  source: TileSource,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  // `cacheId` names the endpoint (version, own template): switching sources
  // must not serve tiles of the previous one.
  const cacheKey = `tile:${source.cacheId}:${z}/${y}/${x}`;
  const cachedBytes = tileCacheGet(cacheKey);
  if (cachedBytes) {
    const data = await decodeTile(cachedBytes, source.strict);
    if (data) return data;
    tileCacheDelete(cacheKey);
  }

  try {
    const url = source.url(z, y, x);
    let fetched: Buffer | null = null;
    if (source.userConfigured) {
      const res = await fetchCustomTile(url);
      if (res.ok) fetched = res.bytes;
    } else {
      const res = await fetchWithResilience(url, { signal });
      if (res.ok) fetched = await readBodyLimited(res, TILE_MAX_BYTES);
    }
    // Decoded before it is cached: a status-200 answer that is no image (a
    // WMS ServiceException, an HTML error page, an empty body) is a missing
    // tile, not imagery to keep for 30 days.
    const data = fetched ? await decodeTile(fetched, source.strict) : null;
    if (!fetched || !data) return null;
    tileCacheSet(
      cacheKey,
      fetched,
      source.cacheId === "esri" ? LIVE_ESRI_TILE_TTL : TILE_TTL,
    );
    return data;
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

/** Tile bytes as raw RGB at tile size; null when they are not an image. */
async function decodeTile(
  bytes: Buffer,
  strict = false,
): Promise<Buffer | null> {
  try {
    if (strict) {
      const { isOpaque, channels } = await openTileImage(bytes).stats();
      if (!isOpaque || channels.slice(0, 3).every((c) => c.min === c.max))
        return null;
    }
    return await openTileImage(bytes)
      .resize(TILE_SIZE, TILE_SIZE, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer();
  } catch {
    return null;
  }
}

/** Edge of a block in tiles: 2,048 px, half of what NAIP's service allows. */
const BLOCK_TILES = 8;
const BLOCKS_AT_ONCE = 2;
/** A picture of a lot took 13 s on 23 December 2026, a tile up to 40 s. */
const BLOCK_TIMEOUT_MS = 90_000;
const BLOCK_MAX_BYTES = 24 * 1024 * 1024;

interface Block {
  tx: number;
  ty: number;
  /** Tiles across and down. */
  nx: number;
  ny: number;
}

/** A block's pixels as RGBA, from the cache where possible; null: none. */
async function loadBlock(
  zoom: number,
  { tx, ty, nx, ny }: Block,
  source: TileSource,
  exportUrl: NonNullable<TileSource["exportUrl"]>,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  const size = [nx * TILE_SIZE, ny * TILE_SIZE] as const;
  const decode = async (bytes: Buffer): Promise<Buffer | null> => {
    try {
      const { data, info } = await openTileImage(bytes)
        .toColourspace("srgb")
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return info.width === size[0] &&
        info.height === size[1] &&
        info.channels === 4
        ? data
        : null;
    } catch {
      return null;
    }
  };
  const cacheKey = `tile:${source.cacheId}:${zoom}/${ty}/${tx}+${nx}x${ny}`;
  const cachedBytes = tileCacheGet(cacheKey);
  if (cachedBytes) {
    const data = await decode(cachedBytes);
    if (data) return data;
    tileCacheDelete(cacheKey);
  }
  try {
    const [minX, , , maxY] = tileBboxEpsg3857(zoom, tx, ty);
    const [, minY, maxX] = tileBboxEpsg3857(zoom, tx + nx - 1, ty + ny - 1);
    const res = await fetchWithResilience(
      exportUrl([minX, minY, maxX, maxY], size),
      { signal },
      { timeoutMs: BLOCK_TIMEOUT_MS, retries: 0 },
    );
    if (!res.ok) return null;
    const bytes = await readBodyLimited(res, BLOCK_MAX_BYTES);
    const data = await decode(bytes);
    if (data) tileCacheSet(cacheKey, bytes, TILE_TTL);
    return data;
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

/** Tiles asked for at once: a public service limits more, it is no faster. */
const TILE_FETCH_CONCURRENCY = 8;

/** Runs `worker` over `items` with at most `limit` in flight, preserving no order. */
async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        await worker(items[index]);
      }
    },
  );
  await Promise.all(runners);
}

export interface AerialCapture {
  /** Raw pixels, RGBA. */
  rgba: Uint8Array;
  width: number;
  height: number;
  /** Longitude of the left edge and latitude of the top edge. */
  originLon: number;
  originLat: number;
  /** Extent in degrees. */
  lonSpan: number;
  latSpan: number;
  zoom: number;
  /** Tiles that loaded, of the tiles asked for. */
  validTileCount: number;
  tileCount: number;
}

/** Half side of the capture around a store, for lots that fit into it. */
export const CAPTURE_RADIUS_M = 125;
/** Larger lots are captured in steps, so a small correction of an outline
 * does not make every image due for a recount. */
const RADIUS_STEP_M = 25;
/** Room beyond the outline for the widest edge band (EDGE_MARGIN_MAX_M). */
const RADIUS_MARGIN_M = 15;
/**
 * Farthest an outline may reach from its store. The picture grows with the
 * square of it: 600 m are about 450 MB of pixels at the detection zoom.
 */
export const MAX_REACH_M = 600;

/** How far an outline reaches from the store, east-west or north-south. */
export function outlineReachM(
  lat: number,
  lon: number,
  outline: BoundaryGeometry,
): number {
  return Math.max(
    0,
    ...outerRings(outline)
      .flat()
      .map(([x, y]) =>
        Math.max(
          Math.abs(y - lat) * METRES_PER_DEGREE,
          Math.abs(x - lon) * metresPerDegreeLon(lat),
        ),
      ),
  );
}

/** Half side of a capture that holds every outline with its edge band. */
export function captureRadiusM(
  lat: number,
  lon: number,
  outlines: readonly BoundaryGeometry[],
): number {
  const reach = Math.max(
    0,
    ...outlines.map((outline) => outlineReachM(lat, lon, outline)),
  );
  return Math.max(
    CAPTURE_RADIUS_M,
    Math.ceil((reach + RADIUS_MARGIN_M) / RADIUS_STEP_M) * RADIUS_STEP_M,
  );
}

/**
 * Captures one image around a store at the zoom it was found at. Tiles that
 * did not load are asked for once more; those still missing stay grey and
 * lower `validTileCount`. The capture never falls back to a coarser zoom:
 * Esri's archive often holds another picture there, of another day.
 */
export async function captureImage(
  candidate: ImageryCandidate,
  lat: number,
  lon: number,
  radiusM: number,
  signal?: AbortSignal,
): Promise<AerialCapture> {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  const zoom = Math.min(DETECTION_ZOOM, candidate.zoom);
  const xMin = lon2tile(lon - dLon, zoom);
  const xMax = lon2tile(lon + dLon, zoom);
  const yMin = lat2tile(lat + dLat, zoom); // rows run southwards
  const yMax = lat2tile(lat - dLat, zoom);
  const width = (xMax - xMin + 1) * TILE_SIZE;
  const height = (yMax - yMin + 1) * TILE_SIZE;
  const rgba = new Uint8Array(width * height * 4).fill(128);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;

  const source = tileSourceForCandidate(candidate);
  const tiles: Array<{ tx: number; ty: number }> = [];
  for (let ty = yMin; ty <= yMax; ty++)
    for (let tx = xMin; tx <= xMax; tx++) tiles.push({ tx, ty });

  /** The same for a source that sends a rectangle in one answer. */
  const loadBlocks = async (
    exportUrl: NonNullable<TileSource["exportUrl"]>,
  ): Promise<typeof tiles> => {
    const missing: typeof tiles = [];
    const blocks: Block[] = [];
    for (let ty = yMin; ty <= yMax; ty += BLOCK_TILES)
      for (let tx = xMin; tx <= xMax; tx += BLOCK_TILES)
        blocks.push({
          tx,
          ty,
          nx: Math.min(BLOCK_TILES, xMax - tx + 1),
          ny: Math.min(BLOCK_TILES, yMax - ty + 1),
        });
    await mapWithConcurrency(blocks, BLOCKS_AT_ONCE, async (block) => {
      signal?.throwIfAborted();
      const data =
        (await loadBlock(zoom, block, source, exportUrl, signal)) ??
        (await loadBlock(zoom, block, source, exportUrl, signal));
      const { tx, ty, nx, ny } = block;
      const stride = nx * TILE_SIZE * 4;
      for (let n = 0; n < nx * ny; n++) {
        const [col, row] = [n % nx, Math.floor(n / nx)];
        const rows = Array.from({ length: data ? TILE_SIZE : 0 }, (_, r) => {
          const from = (row * TILE_SIZE + r) * stride + col * TILE_SIZE * 4;
          return data!.subarray(from, from + TILE_SIZE * 4);
        });
        const opaque = rows.every((line) => {
          for (let i = 3; i < line.length; i += 4)
            if (line[i] !== 255) return false;
          return true;
        });
        if (!data || !opaque) {
          missing.push({ tx: tx + col, ty: ty + row });
          continue;
        }
        const left = (tx + col - xMin) * TILE_SIZE;
        const top = (ty + row - yMin) * TILE_SIZE;
        rows.forEach((line, r) =>
          rgba.set(line, ((top + r) * width + left) * 4),
        );
      }
    });
    return missing;
  };

  const load = async (wanted: typeof tiles): Promise<typeof tiles> => {
    const missing: typeof tiles = [];
    await mapWithConcurrency(
      wanted,
      TILE_FETCH_CONCURRENCY,
      async ({ tx, ty }) => {
        signal?.throwIfAborted();
        const data = await loadTileRgb(zoom, ty, tx, source, signal);
        if (!data) {
          missing.push({ tx, ty });
          return;
        }
        const left = (tx - xMin) * TILE_SIZE;
        const top = (ty - yMin) * TILE_SIZE;
        for (let row = 0; row < TILE_SIZE; row++) {
          for (let col = 0; col < TILE_SIZE; col++) {
            const from = (row * TILE_SIZE + col) * 3;
            const to = ((top + row) * width + (left + col)) * 4;
            rgba[to] = data[from];
            rgba[to + 1] = data[from + 1];
            rgba[to + 2] = data[from + 2];
          }
        }
      },
    );
    return missing;
  };
  let missing = source.exportUrl
    ? await loadBlocks(source.exportUrl)
    : await load(tiles);
  // Nothing at all: an outage or no imagery here; not worth asking again.
  if (!source.exportUrl && missing.length > 0 && missing.length < tiles.length)
    missing = await load(missing);

  const originLon = tile2lon(xMin, zoom);
  const originLat = tile2lat(yMin, zoom);
  return {
    rgba,
    width,
    height,
    originLon,
    originLat,
    lonSpan: tile2lon(xMax + 1, zoom) - originLon,
    latSpan: originLat - tile2lat(yMax + 1, zoom),
    zoom,
    validTileCount: tiles.length - missing.length,
    tileCount: tiles.length,
  };
}
