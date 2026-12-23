/**
 * Results of the analysis: parking-lot fill per chain and fiscal quarter,
 * returns around the chain's report, and how the two go together. Computed
 * in the main process (`shared/analysis/`), only shown by the renderer.
 *
 * Units: fill rates in percent of capacity, changes in percentage points,
 * returns in percent. A value that cannot be given is null with a reason,
 * never 0.
 */
import { z } from "zod";
import { ImageryCandidateSchema } from "../imagery-sources";
import {
  ABSENCE_REASONS,
  SceneKeySchema,
  SOURCE_CLASSES,
} from "../image-series";
import { SegmentSchema } from "./catalogue";
import { IsoDaySchema, TimestampSchema } from "./geometry";
import {
  PriceJumpSchema,
  PriceRoleSchema,
  PriceSeriesInfoSchema,
} from "./prices";
import { IdSchema, TickerSchema } from "./store";

const Count = z.number().int().nonnegative();

// --- What is asked ---------------------------------------------------------------

export const RETURN_WINDOWS = [
  /** Trading days −1 to +1 around the report: the study's outcome. */
  "announcement",
  /** The day after the quarter's end to two trading days before the report. */
  "runup",
  /** Trading days +2 to +60 after the report. */
  "drift",
  /** The fiscal quarter itself: descriptive, it overlaps the images. */
  "quarter",
] as const;
export const ReturnWindowSchema = z.enum(RETURN_WINDOWS);
export type ReturnWindow = z.infer<typeof ReturnWindowSchema>;

/**
 * `hindsight`: every image of the quarter. `known`: only images that were
 * published before the window's first day, on both legs of a pair. The
 * fiscal-quarter window runs while its images are taken, so neither applies
 * to it: every image is used and `Provenance.knowledge` is null.
 */
export const KnowledgeSchema = z.enum(["hindsight", "known"]);
export type Knowledge = z.infer<typeof KnowledgeSchema>;

/**
 * What a store-image's fill is before stores and quarters are formed.
 * - `fill`: vehicles ÷ capacity as counted (default).
 * - `day-adjusted`: less the usual effect of its weekday at the chain, of a
 *   US holiday window and of the kind of image (`analysis/day-effects.ts`).
 * - `scene-adjusted`: less the mean fill of other chains' stores within
 *   15 km in the same image (`analysis/scene-peers.ts`). A level is then a
 *   difference in points and may be negative.
 * An image that cannot be adjusted is left out, never used unadjusted.
 */
export const FILL_BASES = ["fill", "day-adjusted", "scene-adjusted"] as const;
export const FillBasisSchema = z.enum(FILL_BASES);
export type FillBasis = z.infer<typeof FillBasisSchema>;

export const AnalysisQuerySchema = z.object({
  watchlistId: IdSchema,
  window: ReturnWindowSchema,
  knowledge: KnowledgeSchema,
  /** Absent: `fill`. */
  measure: FillBasisSchema.optional(),
  /**
   * Also send the returns of held-out quarters. Only honoured for tickers
   * whose held-out period was opened (`study:openHeldOut`); such quarters
   * are marked and never enter an estimate.
   */
  includeHeldOut: z.boolean(),
});
export type AnalysisQuery = z.infer<typeof AnalysisQuerySchema>;

// --- Fill ------------------------------------------------------------------------

/**
 * A fill rate or a change in fill over the stores of a chain.
 * - `ok`: `needed` stores or more; `value` is set.
 * - `thin`: 5 to `needed` − 1; only `thin` is set. To be drawn hollow and
 *   only on request; never enters an estimate.
 * - `too-few`: 1 to 4; only the number is stated.
 * - `none`: no store.
 */
export const FillMeasureSchema = z.object({
  status: z.enum(["ok", "thin", "too-few", "none"]),
  value: z.number().nullable(),
  /** Standard error of the mean, same unit. */
  se: z.number().nullable(),
  thin: z.object({ value: z.number(), se: z.number().nullable() }).nullable(),
  /** Stores (level) or same-store pairs (change). */
  n: Count,
  needed: Count,
});
export type FillMeasure = z.infer<typeof FillMeasureSchema>;

// --- Reports and returns ------------------------------------------------------------

export const AnnouncementSchema = z.object({
  /** SEC accession number; "synthetic" for the example. */
  accession: z.string().max(40),
  /** When the SEC accepted the 8-K, UTC. */
  acceptedAt: TimestampSchema,
  /** The same moment in New York: "YYYY-MM-DD" and "HH:MM". */
  easternDate: IsoDaySchema,
  easternTime: z.string().regex(/^\d{2}:\d{2}$/),
  /** Accepted at 16:00 or later, so the market reacts the next day. */
  afterClose: z.boolean(),
  /** First trading day the market could react. */
  dayZero: IsoDaySchema,
  /**
   * `prices`: a price series covers the date; read from its days and the
   * exchange's calendar. `weekdays`: none does, holidays are not known.
   */
  dayZeroBasis: z.enum(["prices", "weekdays"]),
});
export type Announcement = z.infer<typeof AnnouncementSchema>;

/**
 * - `found`: one report fits the quarter, or the user picked one.
 * - `pending`: the quarter ended, the report is not in the bundled data yet.
 * - `pick`: several fit; the user has to choose (`announcements:pick`).
 * - `missing`: none is known.
 */
export const AnnouncementStatusSchema = z.enum([
  "found",
  "pending",
  "pick",
  "missing",
]);
export type AnnouncementStatus = z.infer<typeof AnnouncementStatusSchema>;

/** Why a return is not given. */
export const RETURN_MISSING_REASONS = [
  /** The chain has no listed share. */
  "no-ticker",
  "no-prices",
  "not-reported",
  "pick-announcement",
  "no-announcement",
  /** The window has not ended yet ("pending"). */
  "window-running",
  /** The report came too soon after the quarter's end for a run-up. */
  "window-empty",
  /** The window reaches beyond the last imported price. */
  "prices-end-early",
  /** The window starts before the first imported price. */
  "prices-start-late",
  "missing-price",
  /** The market series has no price on one of the days. */
  "missing-market-price",
  /** The same close on every day: the share was not traded. */
  "stale-price",
  /** More than 7 calendar days between the window's prices. */
  "trading-gap",
  /** A close jumped by more than 25 % and nobody confirmed the move. */
  "possible-split",
  /** The share was delisted before the window ended. */
  "delisted",
  /**
   * Withheld: the quarter belongs to the held-out period, or its drift
   * reaches into that period (`heldOut` is then false).
   */
  "held-out",
] as const;
export const ReturnMissingReasonSchema = z.enum(RETURN_MISSING_REASONS);
export type ReturnMissingReason = z.infer<typeof ReturnMissingReasonSchema>;

export const ReturnMeasureSchema = z.object({
  /** Percent. With `marketAdjusted`: the share's return less the market's. */
  value: z.number().nullable(),
  /** Percent: the share's own return over the same days, not adjusted. */
  own: z.number().nullable(),
  reason: ReturnMissingReasonSchema.nullable(),
  /**
   * False: no market series, `value` is the share's own return. It must
   * then not be called abnormal and is never mixed with adjusted ones.
   */
  marketAdjusted: z.boolean(),
  /** False: "price return, dividends not included". */
  dividendsIncluded: z.boolean(),
  /** First and last trading day whose return is in the sum. */
  from: IsoDaySchema.nullable(),
  to: IsoDaySchema.nullable(),
  /** Drift only: the next quarter's report falls inside the window. */
  nextReportInside: z.boolean(),
});
export type ReturnMeasure = z.infer<typeof ReturnMeasureSchema>;

/**
 * Why a chain-quarter is not a point of the estimate over all chains. The
 * chain's own estimate leaves out the same ones, but for the last reason.
 */
export const ESTIMATE_GAPS = [
  /** Only the announcement window is tested. */
  "window-not-tested",
  "held-out",
  /** Ends before 2017 or after September 2026. */
  "outside-study-window",
  "no-pairs",
  /** 1 to 29 same-store pairs. */
  "too-few-pairs",
  /** 30 pairs or more, but not among the images known in time. */
  "not-known-in-time",
  /** See `return.reason`. */
  "no-return",
  /** Fewer than 3 chains to compare with in the calendar quarter. */
  "too-few-chains",
] as const;
export const EstimateGapSchema = z.enum(ESTIMATE_GAPS);
export type EstimateGap = z.infer<typeof EstimateGapSchema>;

// --- Chain-quarters -------------------------------------------------------------------

export const ChainQuarterSchema = z.object({
  ticker: TickerSchema,
  periodEnd: IsoDaySchema,
  /** The quarter runs from the day after this to `periodEnd`. */
  previousEnd: IsoDaySchema,
  /** End of the quarter it is compared with; null: none is known. */
  yearEarlierEnd: IsoDaySchema.nullable(),
  /** Calendar quarter of the period's midpoint, "2024Q1". */
  calendarQuarter: z.string().regex(/^\d{4}Q[1-4]$/),
  /** Ends in the held-out period. */
  heldOut: z.boolean(),
  /** Mean fill rate, percent of capacity. Not comparable across chains. */
  level: FillMeasureSchema,
  /** Same-store change on a year earlier, percentage points. */
  change: FillMeasureSchema,
  /**
   * `change` less the mean change of the segment's chains in the same
   * calendar quarter (this chain included); null with fewer than 3 chains.
   */
  segmentGap: z.number().nullable(),
  segmentChains: Count,
  /**
   * Same-store pairs among all images, and among those public before the
   * window's first day (fiscal-quarter window: before the report's).
   */
  pairs: z.object({ all: Count, known: Count }),
  /** Usable images of the quarter, known in time or not. */
  counted: Count,
  /** The images behind `change`; its number of stores is `change.n`. */
  pairImages: z.object({
    now: Count,
    yearEarlier: Count,
    /** First and last capture day of this year's images. */
    from: IsoDaySchema.nullable(),
    to: IsoDaySchema.nullable(),
  }),
  announcementStatus: AnnouncementStatusSchema,
  announcement: AnnouncementSchema.nullable(),
  /** Set when several reports fit, also after one was picked. */
  announcementChoices: z.array(AnnouncementSchema).max(10),
  /** The return in the window asked for. */
  return: ReturnMeasureSchema,
  /** The return over the fiscal quarter itself, for tables and sentences. */
  quarterReturn: ReturnMeasureSchema,
  /** A point of the chain's own estimate (`ChainRow.estimate`). */
  inEstimate: z.boolean(),
  /** Null: also a point of the estimate over all chains. */
  leftOut: EstimateGapSchema.nullable(),
});
export type ChainQuarter = z.infer<typeof ChainQuarterSchema>;

// --- Estimates ----------------------------------------------------------------------------

/**
 * Read from the 95 % interval and the minimum numbers alone, never from the
 * size of r. "points-to-link": the interval excludes zero. It is no
 * forecast and no proof.
 */
export const VerdictSchema = z.enum([
  "no-clear-link",
  "points-to-link",
  "too-few",
]);
export type Verdict = z.infer<typeof VerdictSchema>;

/**
 * What the number of chain-quarters can show at all: 80 % power, two-sided
 * 5 %, independent quarters. A lower bound over all chains, whose quarters
 * are not independent. Uses n alone, never the data.
 */
export const PowerSchema = z.object({
  /** Smallest |r| found four times in five with `n`; null: n below 4. */
  detectable: z.number().nullable(),
  /** Chain-quarters needed to find reference sizes of r. */
  needed: z.array(z.object({ r: z.number(), n: Count })).max(10),
});
export type Power = z.infer<typeof PowerSchema>;

export const EstimateSchema = z.object({
  verdict: VerdictSchema,
  /** The measure of fill the verdict speaks about. */
  measure: FillBasisSchema,
  /** Null: the window is not tested. */
  power: PowerSchema.nullable(),
  /** Pearson's r of the change in fill and the return; null with `reason`. */
  r: z.number().nullable(),
  /** 95 % interval of r. */
  low: z.number().nullable(),
  high: z.number().nullable(),
  /** Spearman's rank correlation, without an interval. One chain only. */
  rho: z.number().nullable(),
  /** Chain-quarters used, and the least number needed. */
  n: Count,
  needed: Count,
  /** Chains used and needed (pooled estimate; 1 for a chain's own). */
  chains: Count,
  neededChains: Count,
  reason: z
    .enum([
      "few-quarters",
      "few-chains",
      /** Only the announcement window is tested. */
      "window-not-tested",
      /** All fills or all returns are the same. */
      "no-variation",
    ])
    .nullable(),
  /** False: the returns are not market-adjusted (no market series). */
  marketAdjusted: z.boolean(),
});
export type Estimate = z.infer<typeof EstimateSchema>;

/**
 * What keeps a chain below the quarters its estimate needs. Each has one
 * remedy, named here.
 */
export const ESTIMATE_LIMITS = [
  /** None: the stores have no listed share. */
  "no-ticker",
  /** None: no fiscal quarters are bundled. */
  "no-fiscal-calendar",
  /** Read or draw the lot outlines. */
  "no-outlines",
  /** Count the images. */
  "not-counted",
  /** Look at the reasons in `Provenance.excluded`. */
  "images-left-out",
  /** Add stores, or count more of their images. */
  "too-few-pairs",
  /** Use all images, with hindsight. */
  "not-known-in-time",
  /** Import prices. */
  "no-prices",
  /** Choose between reports, or wait for them. */
  "no-report",
  /** Import a longer or complete series, confirm jumps. */
  "prices-incomplete",
] as const;
export const EstimateLimitSchema = z.enum(ESTIMATE_LIMITS);
export type EstimateLimit = z.infer<typeof EstimateLimitSchema>;

// --- Robustness ---------------------------------------------------------------------------

export const PLACEBO_SHIFTS = [
  /**
   * The change in fill one quarter later against this quarter's return. Fill
   * moves slowly, so part of a real link shows here too: it should be weaker
   * than the estimate, not nothing.
   */
  "quarter-later",
  /**
   * The same two years later. Not one year: that change contains this
   * quarter's fill with the opposite sign, so it would never be a placebo.
   */
  "two-years-later",
] as const;
export const PlaceboShiftSchema = z.enum(PLACEBO_SHIFTS);
export type PlaceboShift = z.infer<typeof PlaceboShiftSchema>;

/**
 * Another chain of the same segment and calendar quarter in the chain's
 * place, drawn at random with a fixed seed.
 */
export const OtherChainPlaceboSchema = z.object({
  /** The estimate's own r over the quarters that have another chain. */
  r: z.number().nullable(),
  /** Middle, and the range that holds 95 % of the draws. */
  median: z.number().nullable(),
  low: z.number().nullable(),
  high: z.number().nullable(),
  draws: Count,
  n: Count,
  needed: Count,
  chains: Count,
  neededChains: Count,
  /** Why there is no range; null: there is one. */
  reason: z.enum(["few-quarters", "few-chains", "no-variation"]).nullable(),
});
export type OtherChainPlacebo = z.infer<typeof OtherChainPlaceboSchema>;

/**
 * Counted images of days on which the chain is known to be closed: the fill
 * should be near zero. What remains is staff, abandoned cars and errors.
 */
export const ClosedDaysSchema = z.object({
  images: Count,
  stores: Count,
  /** Images needed for a value. */
  needed: Count,
  /** Median fill, percent of capacity; null below `needed`. */
  fill: z.number().nullable(),
  /** The same stores' median on open days; null without `fill` or images. */
  openFill: z.number().nullable(),
});
export type ClosedDays = z.infer<typeof ClosedDaysSchema>;

/**
 * Checks beside the estimate. They use the estimate's own chain-quarters, so
 * nothing of the held-out period, opened or not. Null: window not tested.
 */
export const RobustnessSchema = z.object({
  shifts: z
    .array(z.object({ shift: PlaceboShiftSchema, estimate: EstimateSchema }))
    .max(PLACEBO_SHIFTS.length),
  otherChain: OtherChainPlaceboSchema.nullable(),
  closedDays: ClosedDaysSchema,
});
export type Robustness = z.infer<typeof RobustnessSchema>;

// --- Which stores the figures rest on --------------------------------------------------------

/** Census regions, and the stores whose state is not known. */
export const REGIONS = [
  "northeast",
  "midwest",
  "south",
  "west",
  "unknown",
] as const;
export const RegionSchema = z.enum(REGIONS);
export type Region = z.infer<typeof RegionSchema>;

/** Every region of `REGIONS` with a store, in that order. */
export const RegionCoverageSchema = z
  .array(
    z.object({
      region: RegionSchema,
      /** The chain's stores in the watchlist (not of the whole chain). */
      stores: Count,
      /** Of those, the ones with a same-store pair. */
      paired: Count,
    }),
  )
  .max(REGIONS.length);
export type RegionCoverage = z.infer<typeof RegionCoverageSchema>;

/** The change of a quarter weighted in other ways, percentage points. */
export const ChangeWeightsSchema = z.object({
  /** Every store the same. */
  equal: z.number().nullable(),
  /**
   * Regions weighted by their stores in the watchlist; null: a region with
   * stores has fewer than 5 pairs.
   */
  region: z.number().nullable(),
});
export type ChangeWeights = z.infer<typeof ChangeWeightsSchema>;

/** 95 % bootstrap interval over stores, percentage points; fixed seed. */
export const BootstrapIntervalSchema = z.object({
  low: z.number(),
  high: z.number(),
  draws: Count,
});
export type BootstrapInterval = z.infer<typeof BootstrapIntervalSchema>;

// --- Chains --------------------------------------------------------------------------------

export const ChainRowSchema = z.object({
  /** Null: stores of the watchlist without a listed share. */
  ticker: TickerSchema.nullable(),
  chain: z.string(),
  segment: SegmentSchema.nullable(),
  /** Last year the share was listed; null while it is, or not known. */
  delistedIn: z.number().int().nullable(),
  stores: z.object({
    total: Count,
    /** With an outline from the map or by hand; an estimated area is none. */
    withOutline: Count,
    /** Excluded: the area is only estimated; the lot has to be drawn. */
    lotEstimated: Count,
    /**
     * Stores with at least one image that may be used, also where the chain
     * is not linked to a share (`gap` "no-ticker").
     */
    counted: Count,
    /** Excluded: the lot is shared with other shops. */
    sharedLot: Count,
    /** Excluded: the lot may be shared and the question is open. */
    lotUnanswered: Count,
    /**
     * Included without a sign of sharing, though nobody confirmed that the
     * lot is the store's own.
     */
    ownLotUnconfirmed: Count,
    outlineUnconfirmed: Count,
  }),
  /**
   * The newest quarter with a same-store pair, else with an image, else
   * with a report; null: the chain has no quarter.
   */
  latest: ChainQuarterSchema.nullable(),
  /** Quarters used: the same as `estimate.n`. */
  quarters: Count,
  /** Of those, the ones with 30 pairs or more known before the window. */
  quartersKnown: Count,
  /**
   * Quarters of the study window, held-out ones aside, that have no return
   * because of a jump nobody confirmed (`possible-split`).
   */
  jumpQuarters: Count,
  estimate: EstimateSchema,
  /**
   * Why the estimate has too few quarters, the first thing to do first.
   * Empty when it has enough or the window is not tested.
   */
  limits: z.array(EstimateLimitSchema),
  prices: PriceSeriesInfoSchema.nullable(),
  /** What keeps the chain from having a result; null: nothing. */
  gap: z
    .enum([
      "no-ticker",
      /** No fiscal quarters are bundled for the ticker. */
      "no-fiscal-calendar",
      "no-outlines",
      "no-images",
      "no-pairs",
      "no-prices",
    ])
    .nullable(),
});
export type ChainRow = z.infer<typeof ChainRowSchema>;

// --- Provenance -------------------------------------------------------------------------------

/** Why a counted image does not enter a figure. */
export const EXCLUSION_REASONS = [
  "not-counted",
  /** Counted with another detector, or on too small a capture. */
  "stale",
  "duplicate",
  /** Taken out by the user (cloud, snow, shifted lot …). */
  "excluded-by-user",
  /** No capture date, or only a month or year. */
  "no-exact-date",
  "unknown-source",
  /** Coarser than 0.35 m, or the resolution is not stated. */
  "too-coarse",
  "incomplete",
  "no-roof-mask",
  "no-outline",
  /** The user said the lot is shared with other shops. */
  "shared-lot",
  /** The area is estimated: a person has to draw the lot. */
  "lot-estimated",
  /** The lot may be shared, and nobody has answered whether it is. */
  "lot-unanswered",
  ...ABSENCE_REASONS,
  "store-closed",
  /** Outside every fiscal quarter that is known. */
  "outside-quarters",
  /**
   * Counted, but the chain has no fiscal quarters to be in: no listed share
   * is linked, or none of the study's (`ChainRow.gap`).
   */
  "no-quarters",
  /** Not published before the window (`known`). */
  "not-known-in-time",
  /** `day-adjusted`: too few images to know the effect of its weekday or holiday. */
  "day-effect-unknown",
  /** `scene-adjusted`: no other chain's store within 15 km in the image. */
  "no-scene-peer",
] as const;
export const ExclusionReasonSchema = z.enum(EXCLUSION_REASONS);
export type ExclusionReason = z.infer<typeof ExclusionReasonSchema>;

/** The reasons that keep every image of a store out. */
export const StoreExclusionSchema = ExclusionReasonSchema.extract([
  "shared-lot",
  "lot-estimated",
  "lot-unanswered",
  "no-quarters",
]);
export type StoreExclusion = z.infer<typeof StoreExclusionSchema>;

export const LIMITATIONS = [
  "synthetic-example",
  /** Satellite images are used; the detector is not validated on them. */
  "detector-not-validated-us-satellite",
  "custom-detector",
  /** Weekday and holiday weeks are not adjusted for. */
  "no-weekday-adjustment",
  /**
   * The weekday and holiday effects come from every image, also from ones
   * published after the report ("known" with `day-adjusted`).
   */
  "day-effects-in-hindsight",
  "esri-pilot-only",
  "own-lot-unconfirmed",
  "outline-unconfirmed",
  "no-market-series",
  "dividends-not-included",
  "specification-not-frozen",
  "held-out-opened",
  /** Capture dates are known to the day only, not the hour. */
  "capture-hour-unknown",
] as const;
export const LimitationSchema = z.enum(LIMITATIONS);
export type Limitation = z.infer<typeof LimitationSchema>;

export const ProvenanceSchema = z.object({
  measure: FillBasisSchema,
  synthetic: z.boolean(),
  computedAt: TimestampSchema,
  /** Null: nothing is counted yet. */
  detector: z.string().max(200).nullable(),
  threshold: z.number().nullable(),
  sqmPerSpace: z.number(),
  /** Images that enter the figures, by source. */
  sources: z
    .array(
      z.object({
        label: z.string().max(200),
        images: Count,
        pilotOnly: z.boolean(),
      }),
    )
    .max(500),
  /** Every image that does not, by the first reason. */
  excluded: z.partialRecord(ExclusionReasonSchema, Count),
  capturedFrom: IsoDaySchema.nullable(),
  capturedTo: IsoDaySchema.nullable(),
  /** Finest and coarsest resolution used, metres per pixel. */
  resolutionFrom: z.number().nullable(),
  resolutionTo: z.number().nullable(),
  /** Which images were asked for; null: the window knows no difference. */
  knowledge: KnowledgeSchema.nullable(),
  /** Median days from capture to publication; null: not known. */
  publicationLagDays: z.number().nullable(),
  market: PriceSeriesInfoSchema.nullable(),
  specification: z.object({ version: z.string(), frozen: z.boolean() }),
  limitations: z.array(LimitationSchema),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

// --- Answers --------------------------------------------------------------------------------------

export const AnalysisOverviewSchema = z.object({
  /** Latest report first; chains without one last, by name. */
  chains: z.array(ChainRowSchema).max(1_000),
  /**
   * Oldest first per chain: every quarter from 2017 to today, with images
   * or without (`counted` 0), and earlier ones with an image.
   */
  quarters: z.array(ChainQuarterSchema).max(50_000),
  /** All chains together, each less the calendar quarter's mean. */
  pooled: EstimateSchema,
  robustness: RobustnessSchema.nullable(),
  provenance: ProvenanceSchema,
});
export type AnalysisOverview = z.infer<typeof AnalysisOverviewSchema>;

export const PriceLineSchema = z.object({
  symbol: TickerSchema,
  adjusted: z.boolean(),
  points: z.array(z.tuple([IsoDaySchema, z.number().positive()])).max(20_000),
  /**
   * The close on day zero of each quarter's report, by `periodEnd`. Null: the
   * points have none (before the first, a gap, or after `withheldAfter`).
   */
  reportCloses: z.record(IsoDaySchema, z.number().positive().nullable()),
  /** The line stops here because later prices are held out; null: it does not. */
  withheldAfter: IsoDaySchema.nullable(),
});
export type PriceLine = z.infer<typeof PriceLineSchema>;

/** One image of one store, as a point of its own. */
export const ChainImageSchema = z.object({
  storeId: IdSchema,
  /** The scene in the store's series. */
  key: SceneKeySchema,
  /** Capture day. */
  date: IsoDaySchema,
  /** Percent of capacity, may exceed 100. */
  fill: z.number(),
  /** Median fill of the store's images listed here. */
  typical: z.number(),
});
export type ChainImage = z.infer<typeof ChainImageSchema>;

export const ChainAnalysisSchema = z.object({
  row: ChainRowSchema,
  /** Oldest first. */
  quarters: z.array(ChainQuarterSchema).max(1_000),
  /** Closes for the upper chart panel; null: no prices imported. */
  prices: PriceLineSchema.nullable(),
  /** Every image that enters the figures as asked for, oldest first. */
  images: z.array(ChainImageSchema).max(1_000_000),
  robustness: RobustnessSchema.nullable(),
  /** Stores with a pair in any quarter, against all of the watchlist. */
  regions: RegionCoverageSchema,
  provenance: ProvenanceSchema,
});
export type ChainAnalysis = z.infer<typeof ChainAnalysisSchema>;

/** One image of a store in the quarter or the one a year earlier. */
export const QuarterImageSchema = z.object({
  key: SceneKeySchema,
  image: ImageryCandidateSchema,
  leg: z.enum(["now", "year-earlier"]),
  sourceClass: z.enum(SOURCE_CLASSES).nullable(),
  count: Count.nullable(),
  /** Percent of capacity; may exceed 100. */
  fill: z.number().nullable(),
  /** Null: the image is used. */
  excluded: ExclusionReasonSchema.nullable(),
  /**
   * Published before the first day of the announcement window; null: no
   * report is matched, or the publication date is not known.
   */
  knownBeforeReport: z.boolean().nullable(),
});
export type QuarterImage = z.infer<typeof QuarterImageSchema>;

export const QuarterStoreSchema = z.object({
  storeId: IdSchema,
  name: z.string(),
  /** Parking spaces, estimated from the outline's area; null: no outline. */
  capacity: z.number().nullable(),
  /** Mean of the used images of the quarter in `Provenance.measure`, percent. */
  fill: z.number().nullable(),
  /**
   * The store's same-store change, points; null: no image of the same kind
   * (orthophoto or satellite) and outline a year earlier.
   */
  change: z.number().nullable(),
  images: z.array(QuarterImageSchema),
});
export type QuarterStore = z.infer<typeof QuarterStoreSchema>;

/** What a chain-quarter is made of. */
export const QuarterAnalysisSchema = z.object({
  quarter: ChainQuarterSchema,
  /** Of `quarter.change`; null while that has no value. */
  interval: BootstrapIntervalSchema.nullable(),
  weights: ChangeWeightsSchema,
  /** Stores with a pair in this quarter. */
  regions: RegionCoverageSchema,
  stores: z.array(QuarterStoreSchema),
  provenance: ProvenanceSchema,
});
export type QuarterAnalysis = z.infer<typeof QuarterAnalysisSchema>;

// --- Held-out period --------------------------------------------------------------------------------

/** Quarters ending on or after this day are held out (draft specification). */
export const HELD_OUT_FROM = "2025-01-01";

export const StudyEventSchema = z.object({
  /**
   * `first-pairing`: fill of a real chain was first set against its return.
   * `first-pairing-transactions`, `-sales`, `-surprise`: the same against a
   * figure the chain reported (`outcomes:links`).
   * `held-out-opened`: the held-out period was opened for the tickers.
   * `jump-confirmed`: the user called a jump in the ticker's prices a real
   * move, which gives the quarter its return; `jump-withdrawn` took it back.
   */
  kind: z.enum([
    "first-pairing",
    "first-pairing-transactions",
    "first-pairing-sales",
    "first-pairing-surprise",
    "held-out-opened",
    "jump-confirmed",
    "jump-withdrawn",
  ]),
  at: TimestampSchema,
  tickers: z.array(TickerSchema).max(1_000),
  /** The jump of the last two kinds. */
  jump: PriceJumpSchema.pick({ day: true, percent: true })
    .extend({ role: PriceRoleSchema })
    .optional(),
  appVersion: z.string().max(40),
});
export type StudyEvent = z.infer<typeof StudyEventSchema>;

/** The permanent record: entries are only ever added. */
export const StudyStatusSchema = z.object({
  heldOutFrom: IsoDaySchema,
  opened: z.array(TickerSchema).max(1_000),
  events: z.array(StudyEventSchema),
  specification: z.object({ version: z.string(), frozen: z.boolean() }),
});
export type StudyStatus = z.infer<typeof StudyStatusSchema>;
