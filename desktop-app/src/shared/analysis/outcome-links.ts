import {
  LINK_OUTCOMES,
  type ChainQuarter,
  type LinkOutcome,
  type OutcomeLink,
  type OutcomeLinks,
  type OutcomeMeasure,
  type OutcomeSeriesInfo,
  type OutcomeValue,
} from "../types";
import { chainEstimate, pooledEstimate } from "./estimates";
import { inStudyWindow } from "./fiscal";

/**
 * The change in fill against each reported outcome and the return, one link
 * at a time (research/SPECIFICATION.md, section 6, P1 to P4). Pure, and the
 * place where held-out figures are masked: a withheld value never leaves it.
 */

export interface OutcomeSeries {
  info: OutcomeSeriesInfo;
  /** Period end → value. */
  values: ReadonlyMap<string, number>;
}

export function outcomeKey(ticker: string, measure: OutcomeMeasure): string {
  return `${ticker}|${measure}`;
}

export interface OutcomeLinksInput {
  synthetic: boolean;
  /**
   * Quarters of an analysis with the announcement window: their returns are
   * masked already.
   */
  quarters: readonly ChainQuarter[];
  /** `outcomeKey` → the stored series. */
  outcomes: ReadonlyMap<string, OutcomeSeries>;
  /** Tickers whose held-out period was opened. */
  opened: ReadonlySet<string>;
  includeHeldOut: boolean;
  marketAdjusted: boolean;
  measure: OutcomeLinks["measure"];
}

/** What a quarter may show of an outcome. */
export function outcomeValue(
  input: Pick<
    OutcomeLinksInput,
    "synthetic" | "outcomes" | "opened" | "includeHeldOut"
  >,
  quarter: ChainQuarter,
  outcome: LinkOutcome,
): OutcomeValue {
  if (outcome === "return") {
    const { value, reason } = quarter.return;
    if (value != null) return { value, reason: null };
    return {
      value: null,
      reason: reason === "held-out" ? "held-out" : "no-return",
    };
  }
  const value = input.outcomes
    .get(outcomeKey(quarter.ticker, outcome))
    ?.values.get(quarter.periodEnd);
  if (value == null) return { value: null, reason: "not-stored" };
  const open =
    input.synthetic ||
    !quarter.heldOut ||
    (input.includeHeldOut && input.opened.has(quarter.ticker));
  return open ? { value, reason: null } : { value: null, reason: "held-out" };
}

/** Null: the ticker has no quarter. A null ticker takes all chains. */
export function outcomeLinks(
  input: OutcomeLinksInput,
  ticker: string | null,
): OutcomeLinks | null {
  const quarters = input.quarters.filter(
    (q) => ticker == null || q.ticker === ticker,
  );
  if (ticker != null && quarters.length === 0) return null;
  // Opened or not, a held-out quarter never enters an estimate.
  const inSample = quarters.filter(
    (q) => !q.heldOut && inStudyWindow(q.periodEnd),
  );
  const withFill = inSample.filter((q) => q.change.value != null).length;
  const links = LINK_OUTCOMES.map((outcome): OutcomeLink => {
    const known = inSample.flatMap((q) => {
      const { value } = outcomeValue(input, q, outcome);
      return value == null ? [] : [{ q, value }];
    });
    const points = known.flatMap(({ q, value }) =>
      q.change.value == null
        ? []
        : [
            {
              chain: q.ticker,
              quarter: q.calendarQuarter,
              x: q.change.value,
              y: value,
            },
          ],
    );
    const options = {
      tested: true,
      // Only a return can be adjusted for the market.
      marketAdjusted: outcome === "return" && input.marketAdjusted,
      measure: input.measure,
    };
    return {
      outcome,
      estimate:
        ticker == null
          ? pooledEstimate(points, options)
          : chainEstimate(points, options),
      withOutcome: known.length,
      withFill,
    };
  });
  const tickers = new Set(quarters.map((q) => q.ticker));
  const sources = [...input.outcomes.values()]
    .map((series) => series.info)
    .filter((info) => tickers.has(info.ticker));
  const reported = new Set(
    [...input.outcomes.values()]
      .filter((series) => series.info.ticker === ticker)
      .flatMap((series) => [...series.values.keys()]),
  );
  return {
    synthetic: input.synthetic,
    scope: ticker == null ? "pooled" : "chain",
    measure: input.measure,
    links,
    quarters: quarters
      .filter((q) => reported.has(q.periodEnd))
      .map((q) => ({
        periodEnd: q.periodEnd,
        heldOut: q.heldOut,
        change: q.change.value,
        values: {
          transactions: outcomeValue(input, q, "transactions"),
          comparable_sales: outcomeValue(input, q, "comparable_sales"),
          revenue_surprise: outcomeValue(input, q, "revenue_surprise"),
          return: outcomeValue(input, q, "return"),
        },
      })),
    sources,
  };
}

/** Tickers of which a fill is on view, or in an estimate, next to `outcome`. */
export function pairedTickers(
  input: OutcomeLinksInput,
  ticker: string | null,
  outcome: OutcomeMeasure,
): string[] {
  return [
    ...new Set(
      input.quarters
        .filter(
          (q) =>
            (ticker == null || q.ticker === ticker) &&
            q.counted > 0 &&
            outcomeValue(input, q, outcome).value != null,
        )
        .map((q) => q.ticker),
    ),
  ];
}
