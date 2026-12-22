import type { TFunction } from "i18next";
import type {
  ChainQuarter,
  ChainRow,
  PriceJump,
  PriceRole,
  PriceSeriesInfo,
  ReturnMeasure,
} from "@shared/types";
import { isoDate, num, signedPercent } from "./format";

/**
 * Large moves of a price series: which of them wait for an answer, and which
 * share moves rest on one that the user confirmed. A return names its first
 * and last trading day, so what lies in it can be read off.
 */

/** Jumps of a series nobody confirmed; they keep share moves out. */
export function openJumps(jumps: readonly PriceJump[]): number {
  return jumps.filter((jump) => !jump.confirmed).length;
}

/**
 * How many large moves the held-out period has; null: none. Their days and
 * sizes stay unknown until it is opened.
 */
export function heldOutJumpsText(
  t: TFunction,
  { heldOutJumps }: Pick<PriceSeriesInfo, "heldOutJumps">,
  role: PriceRole,
): string | null {
  return heldOutJumps
    ? t(`jumps.heldOut.${role}`, {
        count: heldOutJumps,
        formatted: num(heldOutJumps),
      })
    : null;
}

export interface JumpTarget {
  symbol: string;
  role: PriceRole;
  open: number;
}

/** The series to look at first: the chain's own, then the market's. */
export function jumpsToCheck(
  row: ChainRow,
  market: PriceSeriesInfo | null,
): JumpTarget | null {
  const series = [row.prices, market].find((s) => s && openJumps(s.jumps) > 0);
  return series
    ? {
        symbol: series.symbol,
        role: series.role,
        open: openJumps(series.jumps),
      }
    : null;
}

type Moves = Pick<PriceSeriesInfo, "symbol" | "jumps"> | null;

/** The series the share moves of a quarter come from. */
export interface QuarterPrices {
  chain: Moves;
  market: Moves;
}

export interface ConfirmedMove extends PriceJump {
  symbol: string;
  role: PriceRole;
}

/** The confirmed large moves that are part of one share move. */
export function confirmedMoves(
  measure: ReturnMeasure,
  { chain, market }: QuarterPrices,
): ConfirmedMove[] {
  const { from, to, marketAdjusted } = measure;
  if (from == null || to == null) return [];
  const within = (series: Moves, role: PriceRole): ConfirmedMove[] =>
    (series?.jumps ?? [])
      .filter((j) => j.confirmed && j.day >= from && j.day <= to)
      .map((j) => ({ ...j, symbol: series!.symbol, role }));
  return [
    ...within(chain, "chain"),
    ...(marketAdjusted ? within(market, "market") : []),
  ];
}

/** Those of the quarter: around its report and over the quarter itself. */
export function confirmedInQuarter(
  quarter: ChainQuarter,
  prices: QuarterPrices,
): ConfirmedMove[] {
  const moves = [quarter.return, quarter.quarterReturn].flatMap((measure) =>
    confirmedMoves(measure, prices),
  );
  return [...new Map(moves.map((m) => [`${m.role} ${m.day}`, m])).values()];
}

/** "EX1 −62.0%, Mar 3, 2020". */
export function moveText(move: ConfirmedMove): string {
  return `${move.symbol} ${signedPercent(move.percent)}, ${isoDate(move.day)}`;
}
