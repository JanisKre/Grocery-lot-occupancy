import { distinctScenes } from "@shared/image-series";
import {
  ownImageCandidate,
  ownTileTemplate,
  type DatedImagery,
} from "@shared/imagery-own";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { byCaptureDate, type ImageryTimeline } from "@shared/imagery-wayback";
import { getSettings } from "../core/settings.service";
import { customImageryCoverage } from "./custom-imagery.service";
import { naipImages } from "./naip.service";
import { CAPTURE_RADIUS_M } from "./tiles.service";
import { waybackLotHistory } from "./wayback.service";

/**
 * Every dated image of a lot from all sources: Esri's archive, NAIP and the
 * user's own dated images. The archive must answer; the other two add what
 * they have, so an outage of theirs never keeps a store from being counted.
 */

const MIN_WAIT_MS = 300;

/** From when on every lookup asks the sources it asks today. */
const SOURCES_SINCE = "2026-12-23T12:00:00.000Z";

/** Whether a source was added after the store's images were looked up. */
export function hasNewSources(discoveredAt: string): boolean {
  const added = (getSettings().datedImagery ?? []).map((e) => e.addedAt);
  return [SOURCES_SINCE, ...added].some((at) => discoveredAt < at);
}

async function naipOrNone(
  lat: number,
  lon: number,
  radiusM: number,
): Promise<ImageryCandidate[]> {
  try {
    return await naipImages(lat, lon, radiusM);
  } catch (error) {
    console.warn("NAIP catalogue not available, left out:", error);
    return [];
  }
}

async function ownWhereCovered(
  entry: DatedImagery,
  lat: number,
  lon: number,
): Promise<ImageryCandidate[]> {
  const coverage = await customImageryCoverage(
    lat,
    lon,
    undefined,
    ownTileTemplate(entry),
  );
  if (coverage !== "ok" && coverage !== "blank")
    console.warn(`Own images "${entry.name}" left out: ${coverage}`);
  return coverage === "ok" ? [ownImageCandidate(entry, lat)] : [];
}

/**
 * With `withinMs` the answer comes after about that time; sources still at
 * work are then named in `pendingIds`, and the next call waits for the same
 * requests.
 */
export async function lotImages(
  lat: number,
  lon: number,
  {
    withinMs,
    radiusM = CAPTURE_RADIUS_M,
  }: { withinMs?: number; radiusM?: number } = {},
): Promise<ImageryTimeline> {
  const began = Date.now();
  const others: Array<[id: string, Promise<ImageryCandidate[]>]> = [
    ["naip", naipOrNone(lat, lon, radiusM)],
    ...(getSettings().datedImagery ?? []).map(
      (entry, i): [string, Promise<ImageryCandidate[]>] => [
        `own:${i}`,
        ownWhereCovered(entry, lat, lon),
      ],
    ),
  ];
  const archive = await waybackLotHistory(lat, lon, withinMs);
  const timeUp =
    withinMs == null
      ? null
      : new Promise<null>((resolve) => {
          const left = withinMs - (Date.now() - began);
          setTimeout(resolve, Math.max(MIN_WAIT_MS, left), null);
        });
  const found = await Promise.all(
    others.map(([, images]) =>
      timeUp ? Promise.race([images, timeUp]) : images,
    ),
  );
  const pendingIds = [
    ...(archive.pendingIds ?? []),
    ...others.flatMap(([id], i) => (found[i] ? [] : [id])),
  ];
  const { pendingIds: _, ...rest } = archive;
  return {
    ...rest,
    candidates: byCaptureDate(
      distinctScenes([
        ...archive.candidates,
        ...found.flatMap((images) => images ?? []),
      ]),
    ),
    ...(pendingIds.length > 0 ? { pendingIds } : {}),
  };
}
