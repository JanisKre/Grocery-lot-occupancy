/** Batch jobs over the stores of a watchlist, run in the main process. */
import { z } from "zod";
import { TimestampSchema } from "./geometry";
import { IdSchema, StoreSchema, WATCHLIST_MAX_STORES } from "./store";

export const JobKindSchema = z.enum([
  /**
   * Everything a store needs, one store after the other: the detection model
   * if it is missing, the outline, the images and their count.
   */
  "analyse",
]);
export type JobKind = z.infer<typeof JobKindSchema>;

export const JOB_STATES = [
  "running",
  "done",
  "cancelled",
  "failed",
  /** Its watchlist was deleted: nothing is kept, and nothing to say. */
  "removed",
] as const;
export type JobState = (typeof JOB_STATES)[number];

/** Why a job passed a store by without an error. */
export const JobSkipReasonSchema = z.enum([
  /** All its images are counted, and nothing of the map is missing. */
  "up-to-date",
  /** It shares its lot; counted only when asked for by itself. */
  "not-own-lot",
  /** The map has no parking area at the store, nor room to estimate one. */
  "no-parking-mapped",
]);
export type JobSkipReason = z.infer<typeof JobSkipReasonSchema>;

/** What a job does at its current store. */
export const JOB_PHASES = [
  /** Downloads the detection model, once, before the first store. */
  "model",
  "outline",
  /** Looks the archive up; how many images there are is not known yet. */
  "images",
  "count",
] as const;
export type JobPhase = (typeof JOB_PHASES)[number];

const Count = z.number().int().nonnegative();

/** Failed stores a job names; `failed` counts them all. */
export const JOB_FAILURES_MAX = 100;
export const JobFailureSchema = z.object({
  storeId: IdSchema,
  name: z.string(),
  /** "CODE: English detail", or the detail alone. */
  error: z.string().max(500),
});
export type JobFailure = z.infer<typeof JobFailureSchema>;

export const JobSchema = z.object({
  id: z.string().uuid(),
  kind: JobKindSchema,
  watchlistId: IdSchema,
  state: z.enum(JOB_STATES),
  /** Stores in the job; `done` includes the skipped and failed ones. */
  total: Count,
  done: Count,
  failed: Count,
  skipped: z.partialRecord(JobSkipReasonSchema, Count),
  /**
   * Stores the map did not answer for (`StoreOccupancy.awaitsMap` after their
   * turn). They are counted as far as possible and are no failures; the next
   * analysis catches up.
   */
  awaitingMap: Count,
  /**
   * The store in work, during the phase "model" the first one. While images
   * are counted with their number so far, both left out until it is known how
   * many there are.
   */
  current: z
    .object({
      storeId: IdSchema,
      name: z.string(),
      imagesDone: Count.optional(),
      imagesTotal: Count.optional(),
      phase: z.enum(JOB_PHASES).optional(),
      /** Phase "model": the download; the total only if the server states it. */
      receivedBytes: Count.optional(),
      totalBytes: Count.optional(),
    })
    .nullable(),
  startedAt: TimestampSchema,
  finishedAt: TimestampSchema.nullable(),
  /** Why stores failed, the first `JOB_FAILURES_MAX` of them. */
  failures: z.array(JobFailureSchema).max(JOB_FAILURES_MAX),
  /** Why the whole job stopped (`failed`): "CODE: English detail". */
  error: z.string().max(500).optional(),
});
export type Job = z.infer<typeof JobSchema>;

export const JobStartSchema = z.object({
  kind: JobKindSchema,
  watchlistId: IdSchema,
  /**
   * Null: every store of the watchlist. Stores named here are also counted
   * where the lot is shared, and looked up again where no lot was found.
   */
  storeIds: z.array(IdSchema).min(1).max(WATCHLIST_MAX_STORES).nullable(),
  /** Also redo stores that already have a result. Never replaces a drawn or confirmed outline. */
  redo: z.boolean(),
});
export type JobStart = z.infer<typeof JobStartSchema>;

/** Pushed on every step (`jobs:event`). */
export const JobEventSchema = z.object({
  job: JobSchema,
  /** The store the job just changed, as it is stored now. */
  store: StoreSchema.optional(),
});
export type JobEvent = z.infer<typeof JobEventSchema>;
