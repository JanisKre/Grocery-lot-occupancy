/**
 * What the chains reported, and how the change in fill goes together with
 * each step up to the share price: research/SPECIFICATION.md, sections 2, 5
 * and 6. The figures are collected by hand from the earnings releases and
 * imported as one file (docs/outcomes.md).
 */
import { z } from "zod";
import {
  AnalysisQuerySchema,
  EstimateSchema,
  FillBasisSchema,
} from "./analysis";
import { IsoDaySchema, TimestampSchema } from "./geometry";
import { TickerSchema } from "./store";

const Count = z.number().int().nonnegative();

export const OUTCOME_MEASURES = [
  /** Y1: growth of comparable transactions, percent, as reported. */
  "transactions",
  /** Y2: growth of comparable sales, percent, as reported. */
  "comparable_sales",
  /** Y3: standardised unexpected revenue (research/outcomes/surprise.py). */
  "revenue_surprise",
] as const;
export const OutcomeMeasureSchema = z.enum(OUTCOME_MEASURES);
export type OutcomeMeasure = z.infer<typeof OutcomeMeasureSchema>;

/** The steps in their order; the last is the return around the report (Y4). */
export const LINK_OUTCOMES = [...OUTCOME_MEASURES, "return"] as const;
export const LinkOutcomeSchema = z.enum(LINK_OUTCOMES);
export type LinkOutcome = z.infer<typeof LinkOutcomeSchema>;

// --- Import ----------------------------------------------------------------------

export const OUTCOME_FILE_MAX_CHARS = 2_000_000;

/**
 * Why a file is refused as a whole; nothing of it is stored. The same codes
 * and rules as research/outcomes/validate.py.
 */
export const OUTCOME_FILE_PROBLEMS = [
  "missing-column",
  "no-rows",
  "unknown-ticker",
  "unknown-quarter",
  "unknown-measure",
  "bad-date",
  "future-date",
  "read-before-quarter-end",
  "bad-value",
  "value-out-of-range",
  "bad-accession",
  "duplicate",
] as const;
export const OutcomeFileProblemSchema = z.enum(OUTCOME_FILE_PROBLEMS);
export type OutcomeFileProblem = z.infer<typeof OutcomeFileProblemSchema>;

/** What a file holds, without a single value of it. */
export const OutcomePreviewSchema = z.object({
  /** Empty: the file can be imported. */
  problems: z.array(
    z.object({
      code: OutcomeFileProblemSchema,
      /** First row it occurs in (1-based, header = 1), and how many rows. */
      row: z.number().int().positive().nullable(),
      rows: Count,
    }),
  ),
  values: Count,
  chains: Count,
  /** Values of the held-out period, which stay withheld. */
  heldOut: Count,
  from: IsoDaySchema.nullable(),
  to: IsoDaySchema.nullable(),
});
export type OutcomePreview = z.infer<typeof OutcomePreviewSchema>;

/** A stored series of one chain without its values. */
export const OutcomeSeriesInfoSchema = z.object({
  ticker: TickerSchema,
  measure: OutcomeMeasureSchema,
  source: z.enum(["file", "synthetic"]),
  /** File name. */
  sourceName: z.string().max(300),
  importedAt: TimestampSchema,
  /** SHA-256 of the file. */
  hash: z.string().max(64),
  values: z.number().int().positive(),
  /** Of those, the ones of the held-out period. */
  heldOut: Count,
  from: IsoDaySchema,
  to: IsoDaySchema,
});
export type OutcomeSeriesInfo = z.infer<typeof OutcomeSeriesInfoSchema>;

// --- The links -------------------------------------------------------------------

/** The page's query; the window is always the one around the report. */
export const OutcomeLinksRequestSchema = AnalysisQuerySchema.omit({
  window: true,
}).extend({
  /** Null: all chains together. */
  ticker: TickerSchema.nullable(),
});
export type OutcomeLinksRequest = z.infer<typeof OutcomeLinksRequestSchema>;

export const OutcomeLinkSchema = z.object({
  outcome: LinkOutcomeSchema,
  /** Change in fill against this outcome; its verdict reads the interval. */
  estimate: EstimateSchema,
  /**
   * Quarters of the study window, held-out ones aside, that have the
   * outcome, and that have a change in fill.
   */
  withOutcome: Count,
  withFill: Count,
});
export type OutcomeLink = z.infer<typeof OutcomeLinkSchema>;

export const OutcomeValueSchema = z.object({
  value: z.number().nullable(),
  /** Why there is none: withheld, nothing stored, or no return. */
  reason: z.enum(["held-out", "not-stored", "no-return"]).nullable(),
});
export type OutcomeValue = z.infer<typeof OutcomeValueSchema>;

export const OutcomeQuarterSchema = z.object({
  periodEnd: IsoDaySchema,
  heldOut: z.boolean(),
  /** Same-store change in fill, points; null below 30 stores. */
  change: z.number().nullable(),
  values: z.record(LinkOutcomeSchema, OutcomeValueSchema),
});
export type OutcomeQuarter = z.infer<typeof OutcomeQuarterSchema>;

export const OutcomeLinksSchema = z.object({
  synthetic: z.boolean(),
  scope: z.enum(["chain", "pooled"]),
  measure: FillBasisSchema,
  /** One per outcome, in the order of `LINK_OUTCOMES`. */
  links: z.array(OutcomeLinkSchema).length(LINK_OUTCOMES.length),
  /** Oldest first, those with a reported figure; empty over all chains. */
  quarters: z.array(OutcomeQuarterSchema).max(1_000),
  /** The series behind the reported figures. */
  sources: z.array(OutcomeSeriesInfoSchema).max(10_000),
});
export type OutcomeLinks = z.infer<typeof OutcomeLinksSchema>;
