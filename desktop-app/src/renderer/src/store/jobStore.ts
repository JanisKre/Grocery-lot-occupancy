import { create } from "zustand";
import type { Job, JobEvent, JobKind } from "@shared/types";
import type { ScanProgress } from "@shared/image-series";
import { useWatchlistStore } from "./watchlistStore";

/**
 * The analysis the main process runs over many stores, and the scans of
 * single stores. It goes on while pages change;
 * this store only follows it.
 */
interface JobState {
  jobs: Record<string, Job>;
  /** When each job last reported, for its pace. */
  heardAt: Record<string, number>;
  /** Scan per store id, while it runs or as it ended in this run. */
  scans: Record<string, ScanProgress>;
  /** Asks for running jobs and follows them; returns the unsubscribe. */
  follow: () => () => void;
  start: (
    kind: JobKind,
    options?: { storeIds?: string[]; redo?: boolean },
  ) => Promise<void>;
  cancel: (jobId: string) => Promise<void>;
}

/** Refreshing every figure at every store would keep the pages busy. */
const REFRESH_EVERY_MS = 4_000;

export const useJobStore = create<JobState>((set) => {
  let lastTouch = 0;
  const touch = (now: boolean): void => {
    if (!now && Date.now() - lastTouch < REFRESH_EVERY_MS) return;
    lastTouch = Date.now();
    useWatchlistStore.getState().touch();
  };
  return {
    jobs: {},
    heardAt: {},
    scans: {},
    follow: () => {
      void window.api
        .listJobs()
        .then((jobs) =>
          set((s) => ({
            jobs: {
              ...Object.fromEntries((jobs ?? []).map((j) => [j.id, j])),
              ...s.jobs,
            },
          })),
        )
        .catch(() => undefined);
      const stopJobs = window.api.onJobEvent(({ job, store }: JobEvent) => {
        set((s) => ({
          jobs: { ...s.jobs, [job.id]: job },
          heardAt: { ...s.heardAt, [job.id]: Date.now() },
        }));
        if (store)
          useWatchlistStore.getState().putStore(job.watchlistId, store);
        // Of a deleted watchlist nothing is left to ask for.
        if (job.state !== "removed") touch(job.state !== "running");
      });
      const stopScans = window.api.onScanProgress((scan: ScanProgress) => {
        set((s) => ({ scans: { ...s.scans, [scan.storeId]: scan } }));
        if (["done", "cancelled", "failed"].includes(scan.state)) touch(true);
      });
      return () => {
        stopJobs();
        stopScans();
      };
    },
    start: async (kind, { storeIds, redo = false } = {}) => {
      const watchlistId = useWatchlistStore.getState().active?.id;
      if (!watchlistId) return;
      const job = await window.api.startJob({
        kind,
        watchlistId,
        storeIds: storeIds ?? null,
        redo,
      });
      set((s) => ({ jobs: { [job.id]: job, ...s.jobs } }));
    },
    cancel: async (jobId) => {
      await window.api.cancelJob({ jobId });
    },
  };
});

/** The running job of a kind for the open watchlist, or null. */
export function useRunningJob(kind?: JobKind): Job | null {
  const watchlistId = useWatchlistStore((s) => s.active?.id);
  return useJobStore(
    (s) =>
      Object.values(s.jobs).find(
        (j) =>
          j.state === "running" &&
          j.watchlistId === watchlistId &&
          (!kind || j.kind === kind),
      ) ?? null,
  );
}

/** The newest job of a kind for the open watchlist, once it ended. */
export function useLastJob(kind: JobKind): Job | null {
  const watchlistId = useWatchlistStore((s) => s.active?.id);
  return useJobStore((s) => {
    const newest = Object.values(s.jobs)
      .filter((j) => j.kind === kind && j.watchlistId === watchlistId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    return newest && newest.state !== "running" ? newest : null;
  });
}
