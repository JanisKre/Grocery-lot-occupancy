import type { TFunction } from "i18next";
import type {
  Announcement,
  ChainQuarter,
  Estimate,
  EstimateLimit,
  ExclusionReason,
  FillBasis,
  FillMeasure,
  Knowledge,
  ReturnMeasure,
  ReturnWindow,
} from "@shared/types";
import type { ImageryCandidate } from "@shared/imagery-sources";
import {
  dayRange,
  isoDate,
  num,
  percent,
  points,
  signedPercent,
  size,
} from "./format";
import { shownMetric, type FillMetric, type ShownMetric } from "./analysisView";

/**
 * How results are put into words. The rules of docs/ui-system.md,
 * "Statements about figures", live here: a missing value always has its
 * reason, a return without a market series is never called adjusted, and a
 * link is only stated as strongly as the verdict of the main process.
 */

/** Name of an image's source; the example's is the app's own word for it. */
export function imageLabel(t: TFunction, image: ImageryCandidate): string {
  return image.kind === "synthetic" ? t("series.synthetic") : image.label;
}

/** The number of pairs or stores behind a measure, "34 pairs", "12 of 30 pairs". */
export function measureCount(
  t: TFunction,
  measure: FillMeasure,
  kind: "pairs" | "stores" = "pairs",
): string {
  return measure.status === "ok"
    ? t(`analysis.count.${kind}`, {
        count: measure.n,
        formatted: num(measure.n),
      })
    : t(`analysis.countOf.${kind}`, {
        n: num(measure.n),
        needed: num(measure.needed),
      });
}

/** "+2.3 pp", or why there is no value: "Not enough data, 12 of 30 pairs". */
export function measureText(
  t: TFunction,
  measure: FillMeasure,
  metric: ShownMetric,
  showThin: boolean,
): string {
  const write = (value: number, se: number | null): string => {
    const text = metric === "level" ? percent(value, 1) : points(value);
    return se == null
      ? text
      : t("analysis.withError", { value: text, se: size(se) });
  };
  if (measure.status === "ok") return write(measure.value ?? 0, measure.se);
  if (showThin && measure.thin)
    return write(measure.thin.value, measure.thin.se);
  return t("analysis.notEnough");
}

/** Name of a window as it is computed: adjusted or not is part of it. */
export function returnLabel(
  t: TFunction,
  window: ReturnWindow,
  marketAdjusted: boolean,
): string {
  return t(
    `analysis.returnLabel.${window}.${marketAdjusted ? "adjusted" : "raw"}`,
  );
}

/**
 * The moment by which an image had to be published to count as known: the
 * last day before the window starts. "before the report", "at the quarter's
 * end"; the fiscal quarter's own window goes by the report.
 */
export function whenKnown(t: TFunction, window: ReturnWindow): string {
  return t(`whenKnown.${window}`);
}

/** "+1.8%", or the reason it is missing. */
export function returnText(t: TFunction, measure: ReturnMeasure): string {
  return measure.value == null
    ? t(`analysis.returnMissing.${measure.reason ?? "missing-price"}`)
    : signedPercent(measure.value);
}

/** "Nov 7, 2024, 16:05 ET, after the close". */
export function announcementText(
  t: TFunction,
  announcement: Announcement,
): string {
  return t(
    announcement.afterClose ? "analysis.reportAfter" : "analysis.reportBefore",
    {
      date: isoDate(announcement.easternDate),
      time: announcement.easternTime,
    },
  );
}

/** Which way a value points, by what one decimal shows. */
function direction(value: number): "up" | "down" | "flat" {
  const shown = Math.round(value * 10);
  return shown === 0 ? "flat" : shown > 0 ? "up" : "down";
}

/**
 * The share's own move and how it did against the market, as a sentence.
 * Both are named, so the difference is never read as the share's own move.
 */
export function moveSentence(
  t: TFunction,
  measure: ReturnMeasure,
  window: ReturnWindow,
): string {
  const { own, value } = measure;
  if (own == null || value == null)
    return t("analysis.moveMissing", {
      window: t(`analysis.window.${window}`),
      reason: returnText(t, measure),
    });
  const way = direction(own);
  const move = t(`analysis.move.${window}.${way}`, {
    value: percent(Math.abs(own), 1),
  });
  const against = direction(value);
  const [ahead, behind] = way === "up" ? ["more", "less"] : ["better", "worse"];
  const side = !measure.marketAdjusted
    ? "none"
    : against === "flat"
      ? "equal"
      : against === "up"
        ? ahead
        : behind;
  return t(`analysis.moveMarket.${side}`, {
    move,
    value: size(value),
  });
}

/** "36 stores compared, 74 images from Aug 3 – Oct 29, 2026". */
function basisText(t: TFunction, quarter: ChainQuarter): string {
  const { now, from, to } = quarter.pairImages;
  return [
    measureCount(t, quarter.change),
    ...(from && to
      ? [
          t("analysis.imagesFrom", {
            count: now,
            formatted: num(now),
            range: dayRange(from, to),
          }),
        ]
      : []),
  ].join(", ");
}

/** "Quarter to Oct 31, 2026: lots 2.7 percentage points fuller …". */
export function fillSentence(t: TFunction, quarter: ChainQuarter): string {
  const change = quarter.change.value ?? 0;
  return t(`analysis.fillMove.${direction(change)}`, {
    date: isoDate(quarter.periodEnd),
    value: size(change),
    basis: basisText(t, quarter),
  });
}

/** What fill is held against here; empty for the fill as counted. */
export function measureSentence(t: TFunction, measure: FillBasis): string {
  return measure === "fill" ? "" : t(`measure.verdict.${measure}`);
}

/** What a chain without a single usable image is said to lack. */
const WITHOUT_USABLE: ReadonlySet<EstimateLimit> = new Set([
  "no-outlines",
  "not-counted",
  "images-left-out",
]);

/** Counts of a chain of which no image may be used. */
export interface UnusedCounts {
  vehicles: number;
  images: number;
  /** What keeps most of them out; null: not known. */
  reason: ExclusionReason | null;
}

/**
 * The verdict in one plain sentence, or what stands in its way. A measure
 * other than the fill as counted is named with it.
 */
export function verdictText(
  t: TFunction,
  estimate: Estimate,
  context: Parameters<typeof verdictSentence>[2],
): string {
  return [
    verdictSentence(t, estimate, context),
    measureSentence(t, estimate.measure),
  ]
    .filter(Boolean)
    .join(" ");
}

function verdictSentence(
  t: TFunction,
  estimate: Estimate,
  {
    scope,
    knowledge,
    known,
    limit,
    ticker = "",
    unused,
  }: {
    scope: "chain" | "pooled";
    knowledge: Knowledge;
    /** Quarters of the result whose figures were known before the report. */
    known: number;
    /** What is missing first; without it the quarters are too few. */
    limit?: EstimateLimit;
    ticker?: string;
    unused?: UnusedCounts;
  },
): string {
  const values = {
    n: num(estimate.n),
    needed: num(estimate.needed),
    chains: num(estimate.chains),
    neededChains: num(estimate.neededChains),
    ticker,
  };
  if (estimate.reason === "window-not-tested")
    return t("analysis.verdict.notTested");
  // "Nothing is analysed" would be wrong beside the cars that are counted.
  if (unused && limit && WITHOUT_USABLE.has(limit))
    return [
      t("analysis.verdict.unused", {
        count: unused.images,
        formatted: num(unused.images),
        cars: num(unused.vehicles),
      }),
      unused.reason &&
        t("analysis.verdict.unusedWhy", {
          reason: t(`exclusion.${unused.reason}`),
        }),
    ]
      .filter(Boolean)
      .join(" ");
  if (limit) return t(`analysis.verdict.limit.${limit}`, values);
  if (estimate.reason === "few-chains")
    return t("analysis.verdict.fewChains", values);
  if (estimate.reason === "no-variation")
    return t("analysis.verdict.noVariation");
  if (estimate.verdict === "too-few")
    return t("analysis.verdict.tooFew", values);
  const link =
    estimate.verdict === "no-clear-link"
      ? "none"
      : (estimate.r ?? 0) >= 0
        ? "same"
        : "opposite";
  const verdict = t(`analysis.verdict.${link}.${knowledge}.${scope}`, values);
  return knowledge === "known"
    ? verdict
    : `${verdict} ${known > 0 ? t("analysis.verdict.knownOf", { known: num(known) }) : t("analysis.verdict.knownNone")}`;
}

/**
 * Why a quarter is not part of the result; null when it is, or when the
 * window has no result. A chain's own result uses quarters that the one
 * over all chains cannot compare.
 */
export function leftOutText(
  t: TFunction,
  quarter: ChainQuarter,
  scope: "chain" | "pooled",
): string | null {
  const { leftOut } = quarter;
  if (leftOut == null || leftOut === "window-not-tested") return null;
  if (scope === "chain" && quarter.inEstimate) return null;
  return t(`leftOut.${leftOut}`, {
    reason: returnText(t, quarter.return),
  });
}

/** The short form for badges and table cells. */
export function verdictLabel(t: TFunction, estimate: Estimate): string {
  if (estimate.reason === "window-not-tested")
    return t("analysis.verdictShort.not-tested");
  return t(`analysis.verdictShort.${estimate.verdict}`);
}

/** One chain-quarter for screen readers and the tooltip's heading. */
export function quarterLabel(t: TFunction, quarter: ChainQuarter): string {
  return t("analysis.quarterTo", { date: isoDate(quarter.periodEnd) });
}

/** The state of the report: its date, or why there is none. */
export function reportText(t: TFunction, quarter: ChainQuarter): string {
  return quarter.announcement
    ? announcementText(t, quarter.announcement)
    : t(`analysis.announcement.${quarter.announcementStatus}`);
}

/** Everything one point stands for, in one sentence (keyboard, tables). */
export function quarterSentence(
  t: TFunction,
  quarter: ChainQuarter,
  window: ReturnWindow,
  metric: FillMetric,
  showThin: boolean,
  measure: FillBasis,
): string {
  const shown = shownMetric(metric, measure);
  return [
    quarterLabel(t, quarter),
    `${t(`analysis.metric.${shown}`)}: ${measureText(t, quarter[metric], shown, showThin)}, ${measureCount(t, quarter[metric], metric === "change" ? "pairs" : "stores")}`,
    `${t("analysis.report")}: ${reportText(t, quarter)}`,
    `${returnLabel(t, window, quarter.return.marketAdjusted)}: ${returnText(t, quarter.return)}`,
    ...(quarter.heldOut
      ? [t("analysis.heldOutQuarter")]
      : [leftOutText(t, quarter, "chain")].flatMap((reason) =>
          reason ? [t("table.notUsed", { reason })] : [],
        )),
  ].join(". ");
}
