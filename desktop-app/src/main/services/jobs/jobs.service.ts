import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import {
  awaitsMap,
  estimateReasonOf,
  lacksBuildings,
} from "@shared/analysis/admissibility";
import { daysBetween } from "@shared/analysis/dates";
import { appError, errorCode } from "@shared/errors";
import type { SeriesScene } from "@shared/image-series";
import {
  JOB_FAILURES_MAX,
  type Job,
  type JobEvent,
  type JobPhase,
  type JobSkipReason,
  type JobStart,
  type Store,
} from "@shared/types";
import { readStore, readStores } from "../../db/watchlists.repo";
import { readSeriesHeader } from "../../db/image-series.repo";
import { imageSeries, scans } from "../image-series";
import { estimatedWithoutMap, proposedOutline } from "../lots/lot-finder";
import {
  estimateLot,
  flagClaimants,
  lotsOfStore,
  noteOpening,
} from "../lots/lots.service";
import {
  osmSurroundings,
  surroundingsKept,
  type OsmSurroundings,
} from "../lots/osm-areas";
import { activeModelId } from "../imagery/detection.service";
import { downloadModel } from "../imagery/model.service";
import { waybackLotHistory } from "../imagery/wayback.service";
import {
  editableHead,
  noteNoLot,
  proposeOutline,
} from "../watchlists/watchlists.service";

/**
 * Analyses the stores of a watchlist, one after the other: the outline of the
 * lot from OpenStreetMap or an estimated area, the archived images, and their count; before that
 * the detection model, if it is missing. A store that fails does not stop the
 * job. One job runs at a time. It ends with the app; starting it again goes
 * on where it stopped, because stores that are done are passed over.
 */

/** Finished jobs kept for `jobs:list`. */
const HISTORY = 20;
/** Shortest time between two messages about the model's download. */
const DOWNLOAD_STEP_MS = 200;
/** An estimate of a place the map knows no lot at is good for so long. */
const NOT_MAPPED_DAYS = 30;
/** In a job, nobody asks again for so long after no map server answered. */
const MAP_SILENT_MS = 30_000;
/** Shared services: a job leaves this between two stores it asks them for. */
const OSM_GAP_MS = 1_000;

type Outcome =
  | { kind: "done"; awaitsMap: boolean }
  | { kind: "skipped"; reason: JobSkipReason }
  | { kind: "failed"; error: string };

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
    if (this.runs.some(isRunning))
      throw appError("JOB_BUSY", "Another job is running.");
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
        awaitingMap: 0,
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
    void this.work(run, stores, { redo, chosen: wanted != null });
    return started;
  }

  private update(run: Run, change: Partial<Job>, store?: Store): void {
    run.job = { ...run.job, ...change };
    const event = { job: run.job, ...(store ? { store } : {}) };
    for (const listener of this.listeners) listener(event);
  }

  private async work(
    run: Run,
    stores: Store[],
    options: Pick<StepContext, "redo" | "chosen">,
  ): Promise<void> {
    const { signal } = run.controller;
    const { watchlistId, kind } = run.job;
    const stopped = (): Job["state"] => (run.removed ? "removed" : "cancelled");
    mapSilentUntil = 0;
    // The caller gets the job before its first event.
    await setTimeout(0);
    try {
      if (!activeModelId() && stores.length > 0)
        await this.fetchModel(run, stores[0]);
      for (const [index, { id }] of stores.entries()) {
        if (signal.aborted) break;
        // Read again: it may have changed or gone since the job began.
        const store = readStore(watchlistId, id);
        if (!store) {
          this.update(run, { total: run.job.total - 1 });
          continue;
        }
        this.update(run, { current: { storeId: id, name: store.name } });
        const context = this.context(run, store, options, () =>
          lookAhead(watchlistId, stores.slice(index + 1), options, signal),
        );
        const outcome = await analyseStore(context).catch((error: unknown) => {
          signal.throwIfAborted();
          return fail(messageOf(error));
        });
        if (signal.aborted) break;
        const { done, failed, skipped } = run.job;
        if (outcome.kind === "skipped") {
          const n = (skipped[outcome.reason] ?? 0) + 1;
          const change = { ...skipped, [outcome.reason]: n };
          this.update(run, { done: done + 1, skipped: change });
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
        } else {
          const { awaitingMap } = run.job;
          this.update(run, {
            done: done + 1,
            awaitingMap: awaitingMap + (outcome.awaitsMap ? 1 : 0),
          });
        }
      }
      this.finish(run, signal.aborted ? stopped() : "done");
    } catch (error) {
      if (signal.aborted) return this.finish(run, stopped());
      console.error(`Job "${kind}" ended:`, error);
      this.finish(run, "failed", messageOf(error));
    }
  }

  private async fetchModel(run: Run, { id, name }: Store): Promise<void> {
    const current = { storeId: id, name, phase: "model" as const };
    this.update(run, { current });
    let toldAt = 0;
    await downloadModel((receivedBytes, totalBytes) => {
      if (Date.now() - toldAt < DOWNLOAD_STEP_MS) return;
      toldAt = Date.now();
      this.update(run, {
        current: {
          ...current,
          receivedBytes,
          ...(totalBytes && { totalBytes }),
        },
      });
    }, run.controller.signal);
  }

  private context(
    run: Run,
    store: Store,
    options: Pick<StepContext, "redo" | "chosen">,
    onCount: () => void,
  ): StepContext {
    let counting = false;
    return {
      ...options,
      watchlistId: run.job.watchlistId,
      store,
      signal: run.controller.signal,
      stopWith: (stop) => {
        run.stopCurrent = stop;
      },
      at: (phase, images) => {
        if (phase === "count" && !counting) {
          counting = true;
          onCount();
        }
        this.update(run, {
          current: {
            storeId: store.id,
            name: store.name,
            phase,
            ...(images && {
              imagesDone: images.done,
              imagesTotal: images.total,
            }),
          },
        });
      },
      changed: (changed) => this.update(run, {}, changed),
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
  /** The user asked for this store, not for the whole list. */
  chosen: boolean;
  signal: AbortSignal;
  stopWith(stop: (() => void) | null): void;
  at(phase: JobPhase, images?: { done: number; total: number }): void;
  changed(store: Store): void;
}

/** Whether OpenStreetMap is asked for the store's outline (again). */
function needsOutline({ store, redo, chosen }: StepContext): boolean {
  const { lot } = store;
  if (!lot || redo) return !lot || lot.needsCheck;
  // Never where a person drew or confirmed it.
  if (!lot.needsCheck) return false;
  const reason = estimateReasonOf(store);
  // Read from the tiles: the full data may answer by now.
  if (!reason) return lot.detail != null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    chosen ||
    reason === "no-map-answer" ||
    daysBetween(lot.date, today) > NOT_MAPPED_DAYS
  );
}

/** Set when no map server answered; a new job asks at once. */
let mapSilentUntil = 0;
const mapIsSilent = (): boolean => Date.now() < mapSilentUntil;
const noteSilence = (): void => {
  mapSilentUntil = Date.now() + MAP_SILENT_MS;
};

/** One job runs at a time, so its lookups are all there are to space. */
let nextLookupAt = 0;

async function lookUp(
  { lat, lon }: Store,
  signal: AbortSignal,
  fresh = false,
): Promise<OsmSurroundings> {
  if (!fresh && surroundingsKept(lat, lon))
    return osmSurroundings(lat, lon, signal);
  if (mapIsSilent())
    throw appError("OSM_UNAVAILABLE", "no server answered a moment ago");
  const wait = nextLookupAt - Date.now();
  nextLookupAt = Math.max(nextLookupAt, Date.now()) + OSM_GAP_MS;
  if (wait > 0) await setTimeout(wait, undefined, { signal });
  try {
    return await osmSurroundings(lat, lon, signal, fresh);
  } catch (error) {
    if (errorCode(error) === "OSM_UNAVAILABLE") noteSilence();
    throw error;
  } finally {
    nextLookupAt = Math.max(nextLookupAt, Date.now() + OSM_GAP_MS);
  }
}

/**
 * Reads the outline and stores it; returns the store as it is then. Fails
 * with OSM_UNAVAILABLE.
 */
async function readOutline(context: StepContext): Promise<Store> {
  const { watchlistId, store, redo, chosen, signal, changed } = context;
  // Asked to repeat it: an answer kept from the last time is no answer.
  const reason = estimateReasonOf(store);
  const nothingFound = store.lotLookup != null || reason != null;
  const fresh = redo || reason === "no-map-answer" || (chosen && nothingFound);
  const around = await lookUp(store, signal, fresh);
  const ref = { watchlistId, storeId: store.id };
  noteOpening(ref, around);
  const found = lotsOfStore(watchlistId, store, around);
  const outline = proposedOutline(found, around) ?? estimateLot(store, around);
  const stored = outline
    ? proposeOutline(ref, outline)
    : noteNoLot(ref, around.retrievedOn);
  if (!stored) return readStore(watchlistId, store.id) ?? store;
  if (outline?.source === "osm")
    for (const other of flagClaimants({ ...store, ...ref }, found))
      changed(other);
  changed(stored);
  return stored;
}

/** The area to count in for now where no map server answers. */
function estimateWithoutMap({
  watchlistId,
  store,
  changed,
}: StepContext): Store {
  // Mapped before, or known to have no room: that stands.
  if (store.lot || store.lotLookup) return store;
  const today = new Date().toISOString().slice(0, 10);
  const outline = estimatedWithoutMap(store.lat, store.lon, today);
  const ref = { watchlistId, storeId: store.id };
  const stored = outline && proposeOutline(ref, outline);
  if (stored) changed(stored);
  return stored ?? readStore(watchlistId, store.id) ?? store;
}

/**
 * Counts the store's images that have no count yet, and masks those counted
 * while the map did not answer.
 */
async function countImages(
  { watchlistId, redo, signal, stopWith, at }: StepContext,
  store: Store,
): Promise<Outcome> {
  const ref = { watchlistId, storeId: store.id };
  const { scenes } = imageSeries(watchlistId, store);
  const isDue = (s: SeriesScene): boolean =>
    s.status !== "done" || s.stale === true;
  const due =
    redo || !readSeriesHeader(ref)?.discoveredAt || scenes.some(isDue);
  if (due || scenes.some(lacksBuildings))
    // The scan finds the answer kept, so its lookups are spaced as well.
    await lookUp(store, signal).catch((error: unknown) => {
      if (errorCode(error) !== "OSM_UNAVAILABLE") throw error;
    });
  const withoutMap = mapIsSilent();
  if (!due && (withoutMap || !scenes.some(lacksBuildings)))
    return awaitsMap(store, scenes)
      ? { kind: "done", awaitsMap: true }
      : skip("up-to-date");
  at("images");
  const stop = scans.onProgress((p) => {
    // While the archive is looked up, nobody knows how many there are.
    if (p.watchlistId === watchlistId && p.storeId === store.id && p.total)
      at("count", p);
  });
  try {
    stopWith(() => scans.cancel(ref));
    // No image to count: only the buildings are missing.
    const what = due ? { redo } : { keys: [] };
    const end = await scans.start(watchlistId, store, { ...what, withoutMap })
      .ended;
    if (end.state === "failed" && !signal.aborted)
      return fail(end.error ?? "The scan failed.");
    const counted = imageSeries(watchlistId, store).scenes;
    return { kind: "done", awaitsMap: awaitsMap(store, counted) };
  } catch (error) {
    // The user is scanning this store by hand right now.
    if (errorCode(error) === "SCAN_BUSY") return skip("up-to-date");
    throw error;
  } finally {
    stopWith(null);
    stop();
  }
}

/**
 * Asks for the lot and the images of the next store to be counted while this
 * one is: the archive takes up to a minute. The answers are kept, so the
 * store finds them when its turn comes; a failure shows up only then.
 */
function lookAhead(
  watchlistId: string,
  stores: readonly Store[],
  { chosen }: Pick<StepContext, "chosen">,
  signal: AbortSignal,
): void {
  const next = stores.find(
    ({ id, ownLot }) =>
      (chosen || ownLot !== false) &&
      !readSeriesHeader({ watchlistId, storeId: id })?.discoveredAt,
  );
  if (!next) return;
  const ahead = async (): Promise<void> => {
    if (!next.lot) await lookUp(next, signal).catch(() => undefined);
    signal.throwIfAborted();
    await waybackLotHistory(next.lat, next.lon);
  };
  ahead().catch(() => undefined);
}

async function analyseStore(context: StepContext): Promise<Outcome> {
  let { store } = context;
  if (needsOutline(context)) {
    context.at("outline");
    try {
      store = await readOutline(context);
    } catch (error) {
      if (errorCode(error) !== "OSM_UNAVAILABLE") throw error;
      store = estimateWithoutMap(context);
    }
  }
  if (!store.lot) return skip("no-parking-mapped");
  if (store.ownLot === false && !context.chosen) return skip("not-own-lot");
  return countImages(context, store);
}

export const jobs = new JobRunner();
