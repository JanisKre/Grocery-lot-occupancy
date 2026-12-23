import { quarterEndsOf } from "@shared/analysis/assemble";
import type { ImageSeries } from "@shared/image-series";
import { IPC, IPC_PUSH } from "@shared/ipc-channels";
import type { LotCandidates, StoreRef } from "@shared/ipc-schema";
import { ScanProgressSchema } from "@shared/image-series";
import { JobEventSchema } from "@shared/types";
import {
  handCountSamples,
  imageSeries,
  readSceneBoxes,
  reviewScene,
  scans,
} from "../../services/image-series";
import { testCustomImagery } from "../../services/imagery/custom-imagery.service";
import { buildingOverlay } from "../../services/imagery/detection/roof-mask";
import { selectImageryForView } from "../../services/imagery/imagery-source.service";
import { lotImages } from "../../services/imagery/lot-images.service";
import {
  WAYBACK_QUICK_MS,
  waybackTimeline,
  waybackVersionImage,
} from "../../services/imagery/wayback.service";
import { jobs } from "../../services/jobs/jobs.service";
import { lotsOfStore, noteOpening } from "../../services/lots/lots.service";
import { osmSurroundings } from "../../services/lots/osm-areas";
import { example } from "../../services/watchlists/example";
import {
  requireStore,
  requireWatchlist,
} from "../../services/watchlists/watchlists.service";
import { sceneOpinion } from "../../services/ai/scene-opinion.service";
import { appError } from "@shared/errors";
import { handle, push } from "../handle";

/** Lots, jobs, the image series of a store, and the images on the map. */
export function registerImageHandlers(): void {
  handle(IPC.lotCandidates, (ref) => lotCandidates(ref));
  handle(IPC.buildingOverlay, async (request) => {
    const { lat, lon } = request;
    const around = await osmSurroundings(lat, lon).catch(() => null);
    return buildingOverlay(around, request);
  });

  // Progress goes to the window whichever view started the work.
  jobs.onEvent((event) => push(IPC_PUSH.jobEvent, JobEventSchema, event));
  handle(IPC.startJob, (request) => jobs.start(request));
  handle(IPC.cancelJob, ({ jobId }) => {
    jobs.cancel(jobId);
  });
  handle(IPC.listJobs, () => jobs.list());

  scans.onProgress((progress) =>
    push(IPC_PUSH.scanProgress, ScanProgressSchema, progress),
  );
  handle(IPC.scanSeries, ({ keys, images, ...ref }) => {
    const store = requireStore(ref);
    return scans.start(ref.watchlistId, store, { keys, images }).progress;
  });
  handle(IPC.cancelScan, (ref) => scans.cancel(ref));
  handle(IPC.getSeries, (ref) => seriesOf(ref));
  handle(IPC.sceneBoxes, ({ key, ...ref }) =>
    isSynthetic(ref)
      ? null
      : readSceneBoxes(ref.watchlistId, requireStore(ref), key),
  );
  handle(IPC.reviewScene, ({ watchlistId, storeId, key, review }) => {
    requireStore({ watchlistId, storeId });
    reviewScene(watchlistId, storeId, key, review);
  });
  handle(IPC.sceneOpinion, ({ key, ...ref }) => {
    if (isSynthetic(ref))
      throw appError("SYNTHETIC_READONLY", "the example has no images");
    return sceneOpinion(ref.watchlistId, requireStore(ref), key);
  });
  handle(IPC.countingAccuracy, ({ watchlistId }) =>
    handCountSamples(requireWatchlist(watchlistId)),
  );

  handle(IPC.imagerySelect, ({ lat, lon, zoom }) =>
    selectImageryForView(lat, lon, zoom),
  );
  handle(IPC.imageryTimeline, ({ lat, lon, zoom, quick, lot }) => {
    const within = quick ? WAYBACK_QUICK_MS : undefined;
    return lot
      ? lotImages(lat, lon, { withinMs: within })
      : waybackTimeline(lat, lon, zoom, undefined, within);
  });
  handle(IPC.imageryWaybackImage, ({ lat, lon, zoom, version }) =>
    waybackVersionImage(version, lat, lon, zoom),
  );
  handle(IPC.imageryTestCustom, ({ point }) => testCustomImagery(point));
}

const isSynthetic = ({ watchlistId }: StoreRef): boolean =>
  requireWatchlist(watchlistId).synthetic;

async function lotCandidates(ref: StoreRef): Promise<LotCandidates> {
  const store = requireStore(ref);
  const around = await osmSurroundings(store.lat, store.lon);
  noteOpening(ref, around);
  return lotsOfStore(ref.watchlistId, store, around);
}

function seriesOf(ref: StoreRef): ImageSeries {
  if (!isSynthetic(ref)) return imageSeries(ref.watchlistId, requireStore(ref));
  const { scenes, stores, reference } = example();
  const store = stores.find((s) => s.id === ref.storeId);
  return {
    scenes: [...(scenes.get(ref.storeId) ?? [])],
    quarterEnds: store && [...quarterEndsOf(reference, store)],
    discoveredAt: null,
    scan: null,
  };
}
