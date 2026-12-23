import {
  OUTCOME_MEASURES,
  type ChainQuarter,
  type OutcomeMeasure,
} from "../types";
import { outcomeKey, type OutcomeSeries } from "./outcome-links";

/**
 * Invented reported figures for the example's fictional chains, from the
 * example's own changes in fill plus noise that grows with every step. So
 * the first link is the clearest, on purpose; that says nothing about real
 * chains. Deterministic, and never mixed with real figures.
 */

export const EXAMPLE_OUTCOME_SOURCE = "Synthetic example";

/** Percent of growth per point of fill, and the noise of each step. */
export const EXAMPLE_STEPS = {
  transactions: { perPoint: 0.6, noise: 0.9 },
  /** On top of transactions: the basket and prices. */
  ticket: { mean: 2, noise: 1.3 },
  /** Per point of comparable sales above the usual ticket. */
  surprise: { perPoint: 0.35, noise: 0.9 },
} as const;

/** A chain that, like many, does not report its transactions. */
export const EXAMPLE_SILENT_TICKER = "EX6";

/** A number in [0, 1) that depends on the text alone. */
function hashed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}

function noise(key: string, sd: number): number {
  const u = 1 - hashed(`${key} a`);
  return (
    sd *
    Math.sqrt(-2 * Math.log(u)) *
    Math.cos(2 * Math.PI * hashed(`${key} b`))
  );
}

/** `quarters`: the example analysed with every image, the plain fill. */
export function exampleOutcomes(
  quarters: readonly ChainQuarter[],
  now: string,
): Map<string, OutcomeSeries> {
  const values = new Map<string, Map<string, number>>();
  const put = (
    { ticker, periodEnd }: ChainQuarter,
    measure: OutcomeMeasure,
    value: number,
    digits: number,
  ): void => {
    const key = outcomeKey(ticker, measure);
    const series = values.get(key) ?? new Map<string, number>();
    values.set(key, series.set(periodEnd, Number(value.toFixed(digits))));
  };
  for (const quarter of quarters) {
    const change = quarter.change.value ?? quarter.change.thin?.value;
    if (change == null || !quarter.announcement) continue;
    const at = `${quarter.ticker} ${quarter.periodEnd}`;
    const { transactions, ticket, surprise } = EXAMPLE_STEPS;
    const visits =
      transactions.perPoint * change +
      noise(`${at} visits`, transactions.noise);
    const sales = visits + ticket.mean + noise(`${at} sales`, ticket.noise);
    if (quarter.ticker !== EXAMPLE_SILENT_TICKER)
      put(quarter, "transactions", visits, 1);
    put(quarter, "comparable_sales", sales, 1);
    put(
      quarter,
      "revenue_surprise",
      surprise.perPoint * (sales - ticket.mean) +
        noise(`${at} surprise`, surprise.noise),
      2,
    );
  }
  return new Map(
    [...values].map(([key, series]): [string, OutcomeSeries] => {
      const [ticker, name] = key.split("|");
      const days = [...series.keys()].sort();
      return [
        key,
        {
          values: series,
          info: {
            ticker,
            measure: OUTCOME_MEASURES.find((m) => m === name)!,
            source: "synthetic",
            sourceName: EXAMPLE_OUTCOME_SOURCE,
            importedAt: now,
            hash: "synthetic",
            values: series.size,
            heldOut: 0,
            from: days[0],
            to: days[days.length - 1],
          },
        },
      ];
    }),
  );
}
