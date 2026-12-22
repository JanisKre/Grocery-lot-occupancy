import {
  buildMetadataIdentifyUrl,
  emptyImageryMetadata,
  parseEsriIdentify,
  type ImageryMetadata,
} from "@shared/imagery-metadata";
import {
  lat2tile,
  lon2tile,
  type ImageryCandidate,
} from "@shared/imagery-sources";
import { DETECTION_ZOOM } from "@shared/constants";
import {
  buildWaybackTilemapUrl,
  mergeZoomTimelines,
  parseWaybackConfig,
  parseWaybackTilemap,
  WAYBACK_ATTRIBUTION,
  WAYBACK_CONFIG_URL,
  waybackMetadataLayerForZoom,
  type ImageryTimeline,
  type PinnedWayback,
  type WaybackRelease,
} from "@shared/imagery-wayback";
import { cached, TTL } from "../core/cache.service";
import { fetchWithResilience, HttpRequestError } from "../core/http.service";

/**
 * Dated history of the Esri World Imagery basemap at a point (Wayback).
 * Only versions whose image actually changed there are listed: the tilemap
 * service names the release that holds the tile a version shows, and the
 * walk continues just below that release. Methodology: docs/imagery-sources.md.
 */

/** Versions shown per location; older ones are reported as `truncated`. */
export const WAYBACK_TIMELINE_LIMIT = 8;
/**
 * When a quick timeline returns, counted from the call: with the capture
 * dates that have arrived by then. It waits for them a moment in any case,
 * long enough for those in the cache.
 */
export const WAYBACK_QUICK_MS = 2_500;
const MIN_METADATA_WAIT_MS = 300;
/** Walks through the archive at once, and releases that are worth one. */
const MAX_WALKS = 6;
const RELEASES_PER_WALK = 8;
/** How long a failed metadata lookup is not repeated. */
const METADATA_RETRY_MS = 60_000;
/** Requests under way that several callers may wait for. */
const running = new Map<string, Promise<unknown>>();

/** Sends a request once, however many ask for it before it is answered. */
function once<T>(key: string, send: () => Promise<T>): Promise<T> {
  const known = running.get(key) as Promise<T> | undefined;
  if (known) return known;
  const request = send().finally(() => running.delete(key));
  running.set(key, request);
  return request;
}

export async function getWaybackReleases(): Promise<WaybackRelease[]> {
  const key = "wayback:config:v1";
  return once(key, () =>
    cached(key, TTL.waybackConfig, async () => {
      const res = await fetchWithResilience(WAYBACK_CONFIG_URL, {});
      if (!res.ok) throw new Error(`Wayback config ${res.status}`);
      const releases = parseWaybackConfig(await res.json());
      if (releases.length === 0) throw new Error("Wayback config is empty");
      return releases;
    }),
  );
}

async function tilemapAt(
  release: number,
  z: number,
  y: number,
  x: number,
): Promise<{ hasTile: boolean; release: number | null }> {
  // A published version never changes, so its tilemap is safe to keep.
  const key = `wayback:tilemap:v1:${release}:${z}/${y}/${x}`;
  return once(key, () =>
    cached(key, TTL.waybackArchive, async () => {
      const res = await fetchWithResilience(
        buildWaybackTilemapUrl(release, z, y, x),
        {},
      );
      if (!res.ok) throw new Error(`Wayback tilemap ${res.status}`);
      return parseWaybackTilemap(await res.json());
    }),
  );
}

/**
 * Some requests to the metadata service hang while the same one sent again is
 * answered at once; at other times every answer takes half a minute. Hence a
 * short wait first, and longer ones after it.
 */
const METADATA_TIMEOUTS_MS = [6_000, 15_000];
const LAST_METADATA_TIMEOUT_MS = 30_000;

async function fetchPatiently(url: string): Promise<Response> {
  for (const timeoutMs of METADATA_TIMEOUTS_MS)
    try {
      return await fetchWithResilience(
        url,
        {},
        { timeoutMs, retryTimeouts: false },
      );
    } catch (error) {
      if (!(error instanceof HttpRequestError && error.timedOut)) throw error;
    }
  return fetchWithResilience(url, {}, { timeoutMs: LAST_METADATA_TIMEOUT_MS });
}

/** Until when a version's metadata counts as not available. */
const metadataFailed = new Map<string, number>();

/**
 * Capture metadata of the image a version shows; never throws. The quick
 * timeline returns before a slow lookup ends; the next one waits for the
 * same request.
 */
function waybackMetadata(
  release: WaybackRelease,
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImageryMetadata> {
  const metadataUrl = release.metadataLayerUrl;
  if (!metadataUrl) return Promise.resolve(emptyImageryMetadata("esri", zoom));
  const layerId = waybackMetadataLayerForZoom(zoom);
  // ~100 m buckets like the live metadata lookup (imagery-metadata.service).
  const key = `imagery-meta:v1:wayback:${release.release}:${zoom}:${lat.toFixed(3)},${lon.toFixed(3)}`;
  if ((metadataFailed.get(key) ?? 0) > Date.now())
    return Promise.resolve(emptyImageryMetadata("esri", zoom));
  return once(key, () =>
    cached(key, TTL.waybackArchive, async () => {
      const url = buildMetadataIdentifyUrl(metadataUrl, layerId, lat, lon);
      const res = await fetchPatiently(url);
      if (!res.ok) throw new Error(`Wayback metadata ${res.status}`);
      return parseEsriIdentify(await res.json(), zoom, layerId);
    }).catch(() => {
      metadataFailed.set(key, Date.now() + METADATA_RETRY_MS);
      return emptyImageryMetadata("esri", zoom);
    }),
  );
}

/** Each result that arrives within `ms`; `null` for those still running. */
function settledWithin<T>(
  lookups: Promise<T>[],
  ms: number,
): Promise<(T | null)[]> {
  const timeUp = new Promise<null>((resolve) => {
    setTimeout(resolve, ms, null);
  });
  return Promise.all(lookups.map((lookup) => Promise.race([lookup, timeUp])));
}

/**
 * Releases holding a distinct image of the tile at a point, newest first.
 * `hasTile` is false when even the newest version has no imagery at `zoom`.
 *
 * Each answer names the next release to ask, so one walk is a chain of
 * requests. Several walks at once, each over a stretch of the archive, find
 * the same in a fraction of the time for at most one request more each.
 */
async function releasesWithLocalChanges(
  releases: WaybackRelease[],
  lat: number,
  lon: number,
  zoom: number,
  limit: number,
): Promise<{
  holders: WaybackRelease[];
  hasTile: boolean;
  truncated: boolean;
  /** Index of the first release without imagery (end: all have some). */
  stoppedAt: number;
}> {
  const indexOf = new Map(releases.map((r, i) => [r.release, i]));
  const x = lon2tile(lon, zoom);
  const y = lat2tile(lat, zoom);
  const found = new Set<number>();
  // Older versions do not gain imagery the newer ones lack at this zoom.
  let stoppedAt = releases.length;
  const walk = async (from: number, to: number): Promise<void> => {
    for (let i = from; i < Math.min(to, stoppedAt);) {
      const map = await tilemapAt(releases[i].release, zoom, y, x);
      if (!map.hasTile) {
        stoppedAt = Math.min(stoppedAt, i);
        return;
      }
      const holder = indexOf.get(map.release ?? releases[i].release);
      // Holders are never newer than the version asked; anything else would
      // loop.
      if (holder == null || holder < i) return;
      found.add(holder);
      i = holder + 1;
    }
  };
  const walks = Math.max(
    1,
    Math.min(MAX_WALKS, Math.floor(releases.length / RELEASES_PER_WALK)),
  );
  const start = (n: number): number =>
    Math.floor((n * releases.length) / walks);
  await Promise.all(
    Array.from({ length: walks }, (_, n) => walk(start(n), start(n + 1))),
  );
  const holders = [...found].filter((i) => i < stoppedAt).sort((a, b) => a - b);
  return {
    holders: holders.slice(0, limit).map((i) => releases[i]),
    hasTile: stoppedAt > 0,
    truncated: holders.length > limit,
    stoppedAt,
  };
}

/**
 * `firstShown` is the version that first held this image at the point: the
 * image has been public since then, whatever later version is looked at.
 */
function waybackCandidate(
  release: WaybackRelease,
  meta: ImageryMetadata,
  zoom: number,
  firstShown: WaybackRelease = release,
): ImageryCandidate {
  const name = `Esri Wayback ${release.publishedAt}`;
  return {
    id: `wayback:${release.release}:z${zoom}`,
    kind: "esri-wayback",
    label: meta.collection ? `${name} (${meta.collection})` : name,
    capturedAt: meta.capturedAt,
    dateSource: meta.capturedAt ? "esri-wayback-metadata" : "none",
    publishedAt: firstShown.publishedAt,
    resolutionM: meta.resolutionM,
    zoom,
    attribution: meta.source
      ? `${WAYBACK_ATTRIBUTION}, ${meta.source}`
      : WAYBACK_ATTRIBUTION,
    esri: meta,
    wayback: { release: release.release, publishedAt: release.publishedAt },
  };
}

/**
 * Distinct, dated World Imagery versions at a point. Where the newest
 * version has no imagery at `zoom` (Esri publishes z20 only in places), the
 * lookup drops one zoom level once.
 *
 * With `withinMs`, the versions are returned once that time has passed,
 * whatever metadata has arrived by then: Esri's metadata service at times
 * takes half a minute per version, and the list of versions is of use before
 * their capture dates are. Versions still waiting are named in
 * `pendingIds`; their lookups go on and are shared with the next call.
 */
export async function waybackTimeline(
  lat: number,
  lon: number,
  zoom: number,
  limit = WAYBACK_TIMELINE_LIMIT,
  withinMs?: number,
): Promise<ImageryTimeline> {
  const began = Date.now();
  const releases = await getWaybackReleases();
  let z = Math.min(23, Math.max(0, Math.round(zoom)));
  let walk = await releasesWithLocalChanges(releases, lat, lon, z, limit);
  if (!walk.hasTile && z > 0) {
    z -= 1;
    walk = await releasesWithLocalChanges(releases, lat, lon, z, limit);
  }

  // Esri published z20 only from some year on: older versions still have
  // z19 imagery. Continue there instead of ending the timeline.
  const steps: Array<{ release: WaybackRelease; zoom: number }> =
    walk.holders.map((release) => ({ release, zoom: z }));
  let truncated = walk.truncated;
  if (
    walk.hasTile &&
    !walk.truncated &&
    walk.stoppedAt < releases.length &&
    z > 0 &&
    steps.length < limit
  ) {
    const older = await releasesWithLocalChanges(
      releases.slice(walk.stoppedAt),
      lat,
      lon,
      z - 1,
      limit - steps.length,
    );
    for (const release of older.holders) steps.push({ release, zoom: z - 1 });
    truncated = older.truncated;
  }

  const lookups = steps.map((s) =>
    waybackMetadata(s.release, lat, lon, s.zoom),
  );
  const metas =
    withinMs == null
      ? await Promise.all(lookups)
      : await settledWithin(
          lookups,
          Math.max(MIN_METADATA_WAIT_MS, withinMs - (Date.now() - began)),
        );
  // A re-published version can show the very same scene: listed once, as the
  // newest version, but public since the oldest.
  const seen = new Map<string, ImageryCandidate>();
  const candidates: ImageryCandidate[] = [];
  const pendingIds: string[] = [];
  steps.forEach(({ release, zoom: stepZoom }, i) => {
    const meta = metas[i];
    const sceneKey = meta?.capturedAt
      ? `${meta.capturedAt}|${meta.collection ?? ""}|${meta.resolutionM ?? ""}`
      : `release:${release.release}`;
    const listed = seen.get(sceneKey);
    if (listed) {
      listed.publishedAt = release.publishedAt;
      return;
    }
    const candidate = waybackCandidate(
      release,
      meta ?? emptyImageryMetadata("esri", stepZoom),
      stepZoom,
    );
    seen.set(sceneKey, candidate);
    candidates.push(candidate);
    if (!meta) pendingIds.push(candidate.id);
  });
  return {
    candidates,
    zoom: z,
    truncated,
    ...(pendingIds.length > 0 ? { pendingIds } : {}),
  };
}

/**
 * Every image of a lot the archive holds, for its image series: the
 * timelines at the detection zoom and one below, merged (`mergeZoomTimelines`).
 * Each image keeps the zoom it was found at, so it is counted at that zoom.
 */
export async function waybackLotHistory(
  lat: number,
  lon: number,
  withinMs?: number,
): Promise<ImageryTimeline> {
  const [fine, coarse] = await Promise.all([
    waybackTimeline(lat, lon, DETECTION_ZOOM, Infinity, withinMs),
    waybackTimeline(lat, lon, DETECTION_ZOOM - 1, Infinity, withinMs),
  ]);
  return mergeZoomTimelines(fine, coarse);
}

/**
 * The image one version shows at a point and zoom, whether or not the
 * timeline there lists it (the timeline is cut after a few versions, and a
 * version picked in the image history may lie beyond it). The tilemap names
 * the release that holds the tile; its metadata describes the image. Null
 * when the version is unknown or has no imagery at that zoom.
 */
export async function waybackVersionImage(
  version: PinnedWayback,
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImageryCandidate | null> {
  const releases = await getWaybackReleases();
  const release = releases.find((r) => r.release === version.release);
  if (!release) return null;
  const z = Math.min(23, Math.max(0, Math.round(zoom)));
  const map = await tilemapAt(
    release.release,
    z,
    lat2tile(lat, z),
    lon2tile(lon, z),
  );
  if (!map.hasTile) return null;
  const holder = releases.find((r) => r.release === map.release) ?? release;
  const meta = await waybackMetadata(holder, lat, lon, z);
  return waybackCandidate(release, meta, z, holder);
}
