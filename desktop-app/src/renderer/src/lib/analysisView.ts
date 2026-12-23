import type {
  ChainImage,
  ChainQuarter,
  ChainRow,
  ExclusionReason,
  FillMeasure,
  Provenance,
  FillBasis,
} from "@shared/types";

/**
 * From the computed analysis to what a chart or table shows. No figure is
 * computed here: values, standard errors and verdicts come from the main
 * process; this decides which points are drawn, how, and in which order.
 */

/** Milliseconds of a calendar day, the x axis of every chart over time. */
export function dayMs(day: string): number {
  return Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
}

export interface FillPoint {
  value: number;
  se: number | null;
  /** 5 to 29 stores or pairs: drawn hollow, in no estimate. */
  thin: boolean;
}

/** The point of a measure; null leaves a gap, never a zero. */
export function fillPoint(
  measure: FillMeasure,
  showThin: boolean,
): FillPoint | null {
  if (measure.status === "ok" && measure.value != null)
    return { value: measure.value, se: measure.se, thin: false };
  if (showThin && measure.thin)
    return { value: measure.thin.value, se: measure.thin.se, thin: true };
  return null;
}

export type FillMetric = "change" | "level";

/**
 * What a value is written as. Against the neighbors in the same image a
 * level is a difference in points and may be negative, not a percentage.
 */
export type ShownMetric = FillMetric | "against";

export function shownMetric(
  metric: FillMetric,
  measure: FillBasis,
): ShownMetric {
  return metric === "level" && measure === "scene-adjusted"
    ? "against"
    : metric;
}

export interface QuarterPoint {
  quarter: ChainQuarter;
  /** The quarter's end. */
  t: number;
  fill: FillPoint | null;
  /** First trading day after the report; null: not known. */
  dayZero: number | null;
}

/** One entry per chain-quarter, oldest first; a missing value stays a gap. */
export function quarterPoints(
  quarters: readonly ChainQuarter[],
  metric: FillMetric,
  showThin: boolean,
): QuarterPoint[] {
  return quarters.map((quarter) => ({
    quarter,
    t: dayMs(quarter.periodEnd),
    fill: fillPoint(quarter[metric], showThin),
    dayZero: quarter.announcement ? dayMs(quarter.announcement.dayZero) : null,
  }));
}

/** Days two neighbouring fiscal quarters end apart at most. */
const NEXT_QUARTER_DAYS = 125;

/**
 * The stretches a line may connect: neighbouring quarters that both have a
 * full value. Anything else (a gap, a thin quarter) interrupts the line.
 */
export function lineRuns(points: readonly QuarterPoint[]): QuarterPoint[][] {
  const runs: QuarterPoint[][] = [];
  let run: QuarterPoint[] = [];
  const close = (): void => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  for (const point of points) {
    const last = run.at(-1);
    if (!point.fill || point.fill.thin) {
      close();
      continue;
    }
    if (last && point.t - last.t > NEXT_QUARTER_DAYS * 86_400_000) close();
    run.push(point);
  }
  close();
  return runs;
}

/** One image as a dot: the lot's fill less what is usual for it. */
export interface ImagePoint extends ChainImage {
  t: number;
  /** Percentage points. */
  difference: number;
}

/**
 * The images as dots, oldest first. A store with a single image has nothing
 * it could differ from, so it is left out.
 */
export function imagePoints(images: readonly ChainImage[]): ImagePoint[] {
  const perStore = Map.groupBy(images, (i) => i.storeId);
  return images
    .filter((i) => perStore.get(i.storeId)!.length > 1)
    .map((i) => ({ ...i, t: dayMs(i.date), difference: i.fill - i.typical }));
}

/** What is usual at the chain's stores: the middle of their typical fills. */
export function usualFill(images: readonly ChainImage[]): number | null {
  const typical = [...new Map(images.map((i) => [i.storeId, i.typical]))]
    .map(([, value]) => value)
    .sort((a, b) => a - b);
  if (typical.length === 0) return null;
  const half = typical.length / 2;
  return typical.length % 2
    ? typical[Math.floor(half)]
    : (typical[half - 1] + typical[half]) / 2;
}

/**
 * The quarter the tiles speak of: the newest with both a change in fill and a
 * share move, so that both are of the same quarter. A withheld move counts as
 * none; only where no quarter has one, the newest change stands alone.
 */
export function latestShown(
  quarters: readonly ChainQuarter[],
): ChainQuarter | undefined {
  const compared = quarters.filter((q) => q.change.value != null);
  return (
    compared.findLast((q) => q.return.value != null) ??
    compared.findLast((q) => q.return.reason !== "held-out") ??
    compared.at(-1)
  );
}

/** What the upper panel of a chain's chart can show. */
export type ChainView = FillMetric | "images";

/**
 * The views that have something to show, and the one to open with: full
 * quarters first, single images while no quarter has enough stores, thin
 * quarters last.
 */
export function chainViews(
  quarters: readonly ChainQuarter[],
  images: readonly ImagePoint[],
  showThin: boolean,
): { views: ChainView[]; first: ChainView | null } {
  const some = (metric: FillMetric, thin: boolean): boolean =>
    quarters.some((q) => fillPoint(q[metric], thin) != null);
  const views: ChainView[] = [
    ...(["change", "level"] as const).filter((m) => some(m, showThin)),
    ...(images.length > 0 ? (["images"] as const) : []),
  ];
  const first =
    (["change", "level"] as const).find((m) => some(m, false)) ??
    (images.length > 0 ? "images" : (views[0] ?? null));
  return { views, first };
}

export interface ReactionPoint {
  quarter: ChainQuarter;
  x: number;
  y: number;
  thin: boolean;
  heldOut: boolean;
}

/** Chain-quarters with both a change in fill and a return, for the scatter. */
export function reactionPoints(
  quarters: readonly ChainQuarter[],
  showThin: boolean,
): ReactionPoint[] {
  return quarters.flatMap((quarter) => {
    const fill = fillPoint(quarter.change, showThin);
    const y = quarter.return.value;
    return fill && y != null
      ? [
          {
            quarter,
            x: fill.value,
            y,
            thin: fill.thin,
            heldOut: quarter.heldOut,
          },
        ]
      : [];
  });
}

/** Quarters whose return is withheld, and the first of them. */
export function withheldQuarters(quarters: readonly ChainQuarter[]): number {
  return quarters.filter((q) => q.return.reason === "held-out").length;
}

// --- Screener ------------------------------------------------------------------

export const SCREENER_SORTS = [
  "report",
  "ticker",
  "chain",
  "change",
  "return",
  "quarters",
] as const;
export type ScreenerSort = (typeof SCREENER_SORTS)[number];

/** Later than every report: the quarter's report is still to come. */
const NOT_REPORTED = "9999";

/** What a column is sorted by; null: missing, always last. */
function sortValue(row: ChainRow, sort: ScreenerSort): number | string | null {
  const latest = row.latest;
  switch (sort) {
    case "report":
      if (row.delistedIn != null) return null;
      return (
        latest?.announcement?.acceptedAt ??
        (latest?.announcementStatus === "pending" ? NOT_REPORTED : null)
      );
    case "ticker":
      return row.ticker;
    case "chain":
      return row.chain.toLowerCase();
    case "change":
      return latest?.change.value ?? null;
    case "return":
      return latest?.return.value ?? null;
    case "quarters":
      return row.quarters;
  }
}

/**
 * The rows in the asked order. A missing value sorts last in both
 * directions; equal rows keep the order the main process gave them (latest
 * report first). By report, quarters whose report is still to come are the
 * newest, and shares that are no longer listed come last.
 */
export function sortChains(
  rows: readonly ChainRow[],
  sort: ScreenerSort,
  descending: boolean,
): ChainRow[] {
  return rows
    .map((row, index) => ({ row, index, value: sortValue(row, sort) }))
    .sort((a, b) => {
      if (a.value == null || b.value == null)
        return (
          Number(a.value == null) - Number(b.value == null) || a.index - b.index
        );
      const order =
        typeof a.value === "string" || typeof b.value === "string"
          ? String(a.value).localeCompare(String(b.value), undefined, {
              numeric: true,
            })
          : a.value - b.value;
      return (descending ? -order : order) || a.index - b.index;
    })
    .map(({ row }) => row);
}

/** The chain to open first: the one with the most to show. */
export function defaultTicker(rows: readonly ChainRow[]): string | null {
  const listed = rows.filter((r) => r.ticker != null);
  const priced = listed.filter((r) => r.prices != null);
  const best = [...(priced.length > 0 ? priced : listed)].sort(
    (a, b) =>
      b.quarters - a.quarters ||
      b.stores.counted - a.stores.counted ||
      b.stores.total - a.stores.total,
  )[0];
  return best?.ticker ?? null;
}

// --- Provenance ------------------------------------------------------------------

/** Why most counted images are left out; null: none is. */
export function mainExclusion({
  excluded,
}: Pick<Provenance, "excluded">): ExclusionReason | null {
  const reasons = Object.entries(excluded) as [ExclusionReason, number][];
  return (
    reasons
      .filter(([reason, n]) => reason !== "not-counted" && n > 0)
      .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  );
}

export interface ImageTotals {
  images: number;
  /** Images of pilot-only sources (Esri), which exports leave out. */
  pilot: number;
  excluded: number;
}

export function imageTotals(provenance: Provenance): ImageTotals {
  const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);
  return {
    images: sum(provenance.sources.map((s) => s.images)),
    pilot: sum(
      provenance.sources.filter((s) => s.pilotOnly).map((s) => s.images),
    ),
    excluded: sum(Object.values(provenance.excluded).map((n) => n ?? 0)),
  };
}
