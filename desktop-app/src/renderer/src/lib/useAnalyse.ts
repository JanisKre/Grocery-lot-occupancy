import { useMemo } from "react";
import type { Job, Store, StoreOccupancy } from "@shared/types";
import {
  useJobStore,
  useLastJob,
  useRunningJob,
} from "@renderer/store/jobStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { notify } from "./notify";
import { useOccupancy } from "./useOccupancy";

/** Every image found is counted or was tried; a stopped run leaves some. */
function isCounted(occupancy: StoreOccupancy | undefined): boolean {
  return (
    occupancy != null &&
    occupancy.counted > 0 &&
    occupancy.counted + occupancy.failed >= occupancy.images
  );
}

/**
 * Whether the analysis has nothing left to do at a store: its images are
 * counted, its lot is another shop's too, or the map knows no lot and a
 * person has to draw it.
 */
export function isDone(
  store: Store,
  occupancy: StoreOccupancy | undefined,
): boolean {
  return (
    isCounted(occupancy) ||
    store.ownLot === false ||
    (!store.lot && store.lotLookup != null)
  );
}

/** Starts the analysis of the whole list, or of single stores. */
export function startAnalysis(storeIds?: string[]): void {
  void useJobStore
    .getState()
    .start("analyse", storeIds ? { storeIds } : {})
    .catch((error: unknown) => notify.failed(error));
}

/**
 * How far the analysis of the open list is. Counted stores the map did not
 * answer for (`StoreOccupancy.awaitsMap`) are not among the open ones: they
 * have a button of their own, "Ask the map again".
 */
export function useAnalyse(): {
  total: number;
  /** Stores whose images are all counted. */
  counted: number;
  /** Something is counted already, if only a part of one store. */
  begun: boolean;
  /** Stores the next run would work on. */
  open: number;
  /** Counted stores the map still owes an answer for. */
  silent: string[];
  running: Job | null;
  /** The last run of this session, once it ended. */
  last: Job | null;
  /** It went through and left stores behind: trying again is not urgent. */
  again: boolean;
} {
  const stores = useWatchlistStore((s) => s.active?.stores);
  const { byStore } = useOccupancy();
  const running = useRunningJob("analyse");
  const last = useLastJob("analyse");
  const numbers = useMemo(() => {
    const all = stores ?? [];
    return {
      total: all.length,
      counted: all.filter((s) => isCounted(byStore.get(s.id))).length,
      begun: all.some((s) => (byStore.get(s.id)?.counted ?? 0) > 0),
      open: all.filter((s) => !isDone(s, byStore.get(s.id))).length,
      silent: all.flatMap((s) => {
        const of = byStore.get(s.id);
        return of?.awaitsMap && of.counted > 0 ? [s.id] : [];
      }),
    };
  }, [stores, byStore]);
  const again = last?.state === "done" && last.total > 1;
  return { ...numbers, running, last, again };
}

/** Stores measured before a remaining time is given. */
const MEASURED_STORES = 2;

/**
 * Milliseconds a run still takes at the pace it has had: stores that were
 * done before pass in no time and say nothing about it. Null: too early.
 */
export function remainingMs(job: Job, now: number): number | null {
  const worked = job.done - (job.skipped["up-to-date"] ?? 0);
  if (worked < MEASURED_STORES) return null;
  const pace = (now - Date.parse(job.startedAt)) / worked;
  return Math.max(0, pace * (job.total - job.done));
}
