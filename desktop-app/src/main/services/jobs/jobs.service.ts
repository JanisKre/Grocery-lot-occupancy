import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { appError, errorCode } from "@shared/errors";
import type { SeriesScene } from "@shared/image-series";
import {
  JOB_FAILURES_MAX,
  type Job,
  type JobEvent,
  type JobKind,
  type JobSkipReason,
  type JobStart,
  type Store,
} from "@shared/types";
import { readStore, readStores } from "../../db/watchlists.repo";
import { readSeriesHeader } from "../../db/image-series.repo";
import { imageSeries, scans } from "../image-series";
import { proposedOutline } from "../lots/lot-finder";
import { flagClaimants, lotsOfStore, noteOpening } from "../lots/lots.service";
import { osmSurroundings, type OsmSurroundings } from "../lots/osm-areas";
import { activeModelId } from "../imagery/detection.service";
import {
  editableHead,
  noteNoLot,
  proposeOutline,
} from "../watchlists/watchlists.service";

/**
 * Jobs over the stores of a watchlist, one store after the other: reading
 * lot outlines from OpenStreetMap, and counting archived images. One job of
 * each kind runs at a time; jobs end with the app and are not resumed, but
 * a new one passes over the stores that are done.
 */

/** Finished jobs kept for `jobs:list`. */
const HISTORY = 20;
/** OpenStreetMap not answering this often in a row ends the job. */
const MAX_OSM_FAILURES = 3;
const OSM_GAP_MS = 1_000;
const FROM_CACHE_MS = 100;

type Outcome =
  /** `others`: further stores the step changed. */
  | { kind: "done"; store?: Store; others?: Store[] }
  | { kind: "skipped"; reason: JobSkipReason; store?: Store }
  | { kind: "failed"; error: string };

const DONE: Outcome = { kind: "done" };
const skip = (reason: JobSkipReason): Outcome => ({ kind: "skipped", reason });
const fail = (error: string): Outcome => ({ kind: "failed", error });

interface Run {
  job: Job;
  controller: AbortController;
  /** The watchlist is being deleted. */
  removed: boolean;
  /** Stops the store in work at once. */
  stopCurrent: (() => void) | null;
}

export class JobRunner {
  private readonly runs: Run[] = [];
  private readonly listeners = new Set<(event: JobEvent) => void>();

  onEvent(listener: (event: JobEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Newest first. */
  list(): Job[] {
    return this.runs.map((run) => run.job).reverse();
  }

  cancel(jobId: string): boolean {
    const run = this.runs.find((r) => r.job.id === jobId);
    if (!run || !isRunning(run)) return false;
    run.controller.abort();
    run.stopCurrent?.();
    return true;
  }

  /** Stops the jobs of a watchlist (it is being deleted). */
  cancelWatchlist(watchlistId: string): void {
    for (const run of this.runs)
      if (run.job.watchlistId === watchlistId && isRunning(run)) {
        run.removed = true;
        this.cancel(run.job.id);
      }
  }

  start({ kind, watchlistId, storeIds, redo }: JobStart): Job {
    editableHead(watchlistId);
    if (this.runs.some((r) => r.job.kind === kind && isRunning(r)))
      throw appError("JOB_BUSY", "Another job of this kind is running.");
    if (kind === "scan" && !activeModelId())
      throw appError("SCAN_NEEDS_MODEL", "The detection model is missing.");
    const wanted = storeIds && new Set(storeIds);
    const stores = readStores(watchlistId).filter(
      (s) => !wanted || wanted.has(s.id),
    );
    const run: Run = {
      job: {
        id: randomUUID(),
        kind,
        watchlistId,
        state: "running",
        total: stores.length,
        done: 0,
        failed: 0,
        skipped: {},
        failures: [],
        current: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      },
      controller: new AbortController(),
      removed: false,
      stopCurrent: null,
    };
    this.runs.push(run);
    const finished = this.runs.filter((r) => !isRunning(r));
    if (finished.length > HISTORY)
      this.runs.splice(this.runs.indexOf(finished[0]), 1);
    const started = run.job;
    void this.work(run, stores, redo);
    return started;
  }

  private update(run: Run, change: Partial<Job>, store?: Store): void {
    run.job = { ...run.job, ...change };
    const event = { job: run.job, ...(store ? { store } : {}) };
    for (const listener of this.listeners) listener(event);
  }

  private async work(run: Run, stores: Store[], redo: boolean): Promise<void> {
    const { signal } = run.controller;
    const { watchlistId, kind } = run.job;
    const stopped = (): Job["state"] => (run.removed ? "removed" : "cancelled");
    // The caller gets the job before its first event.
    await setTimeout(0);
    let failuresInRow = 0;
    try {
      for (const { id } of stores) {
        if (signal.aborted) break;
        // Read again: it may have changed or gone since the job began.
        const store = readStore(watchlistId, id);
        if (!store) {
          this.update(run, { total: run.job.total - 1 });
          continue;
        }
        this.update(run, { current: { storeId: id, name: store.name } });
        const outcome = await steps[kind](this.context(run, store, redo));
        if (signal.aborted) break;
        const { done, failed, skipped } = run.job;
        if (outcome.kind === "skipped") {
          const n = (skipped[outcome.reason] ?? 0) + 1;
          const change = { ...skipped, [outcome.reason]: n };
          this.update(run, { done: done + 1, skipped: change }, outcome.store);
        } else if (outcome.kind === "failed") {
          console.warn(`Job "${kind}", store ${id}: ${outcome.error}`);
          const failure = {
            storeId: id,
            name: store.name,
            error: outcome.error.slice(0, 500),
          };
          this.update(run, {
            done: done + 1,
            failed: failed + 1,
            failures: [...run.job.failures, failure].slice(0, JOB_FAILURES_MAX),
          });
          if (
            errorCode(outcome.error) === "OSM_UNAVAILABLE" &&
            ++failuresInRow >= MAX_OSM_FAILURES
          )
            throw new Error(outcome.error);
          continue;
        } else {
          for (const other of outcome.others ?? []) this.update(run, {}, other);
          this.update(run, { done: done + 1 }, outcome.store);
        }
        failuresInRow = 0;
      }
      this.finish(run, signal.aborted ? stopped() : "done");
    } catch (error) {
      if (signal.aborted) return this.finish(run, stopped());
      console.error(`Job "${kind}" ended:`, error);
      this.finish(run, "failed", messageOf(error));
    }
  }

  private context(run: Run, store: Store, redo: boolean): StepContext {
    return {
      watchlistId: run.job.watchlistId,
      store,
      redo,
      signal: run.controller.signal,
      stopWith: (stop) => {
        run.stopCurrent = stop;
      },
      images: (imagesDone, imagesTotal) =>
        this.update(run, {
          current: {
            storeId: store.id,
            name: store.name,
            imagesDone,
            imagesTotal,
          },
        }),
    };
  }

  private finish(run: Run, state: Job["state"], error?: string): void {
    run.stopCurrent = null;
    this.update(run, {
      state,
      current: null,
      finishedAt: new Date().toISOString(),
      ...(error ? { error: error.slice(0, 500) } : {}),
    });
  }
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const isRunning = (run: Run): boolean => run.job.state === "running";

interface StepContext {
  watchlistId: string;
  store: Store;
  redo: boolean;
  signal: AbortSignal;
  stopWith(stop: (() => void) | null): void;
  images(done: number, total: number): void;
}

const steps: Record<JobKind, (context: StepContext) => Promise<Outcome>> = {
  outlines: async ({ watchlistId, store, redo, signal }) => {
    // A drawn or confirmed outline is never replaced.
    if (store.lot && !(redo && store.lot.needsCheck)) return skip("up-to-date");
    if (store.lotLookup && !redo) return skip("no-parking-mapped");
    const askedAt = Date.now();
    let around: OsmSurroundings;
    try {
      // Asked to repeat it: an answer kept from the last time is no answer.
      const fresh = store.lotLookup != null;
      around = await osmSurroundings(store.lat, store.lon, signal, fresh);
    } catch (error) {
      if (errorCode(error) !== "OSM_UNAVAILABLE") throw error;
      return fail(messageOf(error));
    }
    // Overpass is a shared service: a job leaves gaps between its requests
    // (an answer from the cache takes no time).
    if (Date.now() - askedAt > FROM_CACHE_MS)
      await setTimeout(OSM_GAP_MS, undefined, { signal }).catch(() => {});
    const ref = { watchlistId, storeId: store.id };
    noteOpening(ref, around);
    const found = lotsOfStore(watchlistId, store, around);
    const outline = proposedOutline(found, around.retrievedOn);
    if (!outline) {
      const asked = noteNoLot(ref, around.retrievedOn) ?? undefined;
      return { ...skip("no-parking-mapped"), store: asked };
    }
    const stored = proposeOutline(ref, outline);
    if (!stored) return skip("up-to-date");
    return { kind: "done", store: stored, others: flagClaimants(ref, found) };
  },

  scan: async ({ watchlistId, store, redo, signal, stopWith, images }) => {
    if (!store.lot) return skip("no-outline");
    if (store.ownLot === false) return skip("not-own-lot");
    const ref = { watchlistId, storeId: store.id };
    const { scenes } = imageSeries(watchlistId, store);
    const isDue = (s: SeriesScene): boolean =>
      s.status !== "done" || s.stale === true;
    if (!redo && readSeriesHeader(ref)?.discoveredAt && !scenes.some(isDue))
      return skip("up-to-date");
    const stop = scans.onProgress((p) => {
      // While the archive is looked up, nobody knows how many there are.
      if (p.watchlistId === watchlistId && p.storeId === store.id && p.total)
        images(p.done, p.total);
    });
    try {
      stopWith(() => scans.cancel(ref));
      const end = await scans.start(watchlistId, store, { redo }).ended;
      if (signal.aborted) return DONE;
      return end.state === "failed"
        ? fail(end.error ?? "The scan failed.")
        : DONE;
    } catch (error) {
      // The user is scanning this store by hand right now.
      if (errorCode(error) === "SCAN_BUSY") return skip("up-to-date");
      throw error;
    } finally {
      stopWith(null);
      stop();
    }
  },
};

export const jobs = new JobRunner();
