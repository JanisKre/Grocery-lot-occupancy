import { useEffect, useMemo, useRef } from "react";
import { DETECTION_ZOOM } from "@shared/constants";
import {
  distinctScenes,
  sceneKey,
  type ImageSeries,
} from "@shared/image-series";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { isSameImage, type ImageryTimeline } from "@shared/imagery-wayback";
import type { Store } from "@shared/types";
import { useOnline } from "@renderer/hooks/use-online";
import { useQuery } from "@renderer/lib/useQuery";
import { useJobStore } from "@renderer/store/jobStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { seriesPoints, type SeriesPoint } from "./StoreSeriesChart";

/** Calls after which a date that still has not come is left open. */
const MAX_CALLS = 20;

/** One dated image of a store's lot, counted or not. */
export interface StoreImage {
  key: string;
  image: ImageryCandidate;
  /** Null: the archive has it, nothing is counted on it yet. */
  point: SeriesPoint | null;
  /** Its capture date is still being asked for. */
  pending: boolean;
}

/** When it was taken, or at the latest while that is not known. */
const dayOf = ({ image }: StoreImage): string =>
  image.capturedAt ?? image.wayback?.publishedAt ?? "";

/** The images of the store's series and those the archive has beside them. */
export function mergeImages(
  series: ImageSeries | null,
  timeline: ImageryTimeline | null,
  store: Store,
): StoreImage[] {
  const held = (series ? seriesPoints(series, store) : []).map(
    (point): StoreImage => ({
      key: point.scene.key,
      image: point.scene.image,
      point,
      pending: false,
    }),
  );
  const keys = new Set(held.map((h) => h.key));
  const pending = new Set(timeline?.pendingIds);
  const found = distinctScenes(timeline?.candidates ?? []).flatMap(
    (image): StoreImage[] =>
      keys.has(sceneKey(image)) || held.some((h) => isSameImage(h.image, image))
        ? []
        : [
            {
              key: sceneKey(image),
              image,
              point: null,
              pending: pending.has(image.id),
            },
          ],
  );
  return [...held, ...found].sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
}

/**
 * Every image there is of a store's lot, oldest first: at once from the
 * archive, without an outline or a count, and with the counts once there are
 * any. The versions come first; their capture dates may follow.
 */
export function useStoreImages(store: Store): {
  images: StoreImage[];
  series: ImageSeries | null;
  /** Nothing to show yet, but an answer is on its way. */
  loading: boolean;
  /** Dates are still being asked for. */
  dating: boolean;
  /** Why the archive did not answer. */
  error: unknown;
  retry: () => void;
} {
  const watchlist = useWatchlistStore((s) => s.active)!;
  const revision = useWatchlistStore((s) => s.revision);
  const scan = useJobStore((s) => s.scans[store.id]);
  const online = useOnline();
  const { synthetic } = watchlist;

  const series = useQuery(
    `${store.id} ${revision} ${scan?.done} ${scan?.state}`,
    () =>
      window.api.getSeries({ watchlistId: watchlist.id, storeId: store.id }),
  );
  const place = {
    lat: store.lat,
    lon: store.lon,
    zoom: DETECTION_ZOOM,
    lot: true,
  };
  // Asked again as soon as the computer is back online.
  const asked = synthetic ? null : `${store.id} ${online}`;
  // Each call answers soon, with the dates that have arrived by then.
  const archive = useQuery(asked, () =>
    window.api.imageryTimeline({ ...place, quick: true }),
  );
  const { data: timeline, loading: asking, reload } = archive;
  const undated = timeline?.pendingIds?.length ?? 0;
  const calls = useRef(0);
  useEffect(() => {
    if (asking || undated === 0 || calls.current >= MAX_CALLS) return;
    calls.current++;
    reload();
  }, [asking, undated, reload]);
  const images = useMemo(
    () => mergeImages(series.data, timeline, store),
    [series.data, timeline, store],
  );
  return {
    images,
    series: series.data,
    loading:
      images.length === 0 &&
      ((series.loading && !series.data) || (asking && !timeline)),
    dating: undated > 0 && asking,
    error: archive.error,
    retry: reload,
  };
}
