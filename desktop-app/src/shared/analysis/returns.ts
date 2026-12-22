import {
  PRICE_JUMP,
  type Announcement,
  type ReturnMeasure,
  type ReturnMissingReason,
  type ReturnWindow,
} from "../types";
import { indexFrom, tradingDayFrom } from "./announcements";
import { addDays, daysBetween } from "./dates";
import { lastSession, sessionsBetween } from "./exchange";

/**
 * Returns around a report and over a fiscal quarter (research/
 * SPECIFICATION.md, Y4). Simple daily returns, less the market's where a
 * market series is stored. A price that is missing, stale or suspect gives
 * no return; nothing is interpolated.
 */

/** Daily closes, oldest first, one per date. */
export interface PriceSeries {
  symbol: string;
  /** Closes are adjusted for splits and dividends. */
  adjusted: boolean;
  dates: readonly string[];
  closes: readonly number[];
  /** Days whose jump the user confirmed as a real move. */
  confirmedJumps?: ReadonlySet<string>;
}

/** Longest span of the days −2 to +1, and between two prices of a window. */
export const MAX_GAP_DAYS = 7;
/** Oldest a price may be to stand for a quarter's end. */
export const MAX_PRICE_AGE_DAYS = 5;
/** Last trading day of the drift window. */
export const DRIFT_END = 60;

export interface ReturnInput {
  firm: PriceSeries | null;
  market: PriceSeries | null;
  /** `tradingDaysOf` the two series. */
  tradingDays: readonly string[];
  previousEnd: string;
  periodEnd: string;
  /** Null: no report is matched. */
  announcement: Announcement | null;
  /** Day 0 of the next quarter's report, if known. */
  nextDayZero: string | null;
  /** Last year the share was listed; null while it is. */
  delistedIn: number | null;
  today: string;
}

/**
 * The days a price is expected on: the exchange's trading days over the
 * span of the series, and every day either of them has a price for. A day
 * that one series lacks is then missing; it does not move the window.
 */
export function tradingDaysOf(
  firm: PriceSeries | null,
  market: PriceSeries | null,
): readonly string[] {
  const dates = [firm?.dates ?? [], market?.dates ?? []].filter(
    (d) => d.length > 0,
  );
  if (dates.length === 0) return [];
  const from = dates.map((d) => d[0]).sort()[0];
  const to = dates
    .map((d) => d[d.length - 1])
    .sort()
    .at(-1)!;
  return [...new Set([...sessionsBetween(from, to), ...dates.flat()])].sort();
}

function result(
  input: Pick<ReturnInput, "firm" | "market">,
  part: Partial<ReturnMeasure>,
): ReturnMeasure {
  return {
    value: null,
    own: null,
    reason: null,
    marketAdjusted: input.market != null,
    dividendsIncluded: input.firm?.adjusted ?? true,
    from: null,
    to: null,
    nextReportInside: false,
    ...part,
  };
}

/** Why the firm has no price on `day`. */
function whyNoPrice(
  firm: PriceSeries,
  day: string,
  input: Pick<ReturnInput, "delistedIn" | "today">,
): ReturnMissingReason {
  if (day < firm.dates[0]) return "prices-start-late";
  if (day <= firm.dates[firm.dates.length - 1]) return "missing-price";
  if (input.delistedIn != null && Number(day.slice(0, 4)) >= input.delistedIn)
    return "delisted";
  return day >= input.today ? "window-running" : "prices-end-early";
}

function closeOn(series: PriceSeries, day: string): number | null {
  const i = indexFrom(series.dates, day);
  return series.dates[i] === day ? series.closes[i] : null;
}

/**
 * A move that only a split or a look by the user explains. Also checked in
 * a series said to be adjusted: whether it is cannot be seen from outside.
 */
function isOpenJump(
  series: PriceSeries,
  day: string,
  before: number,
  after: number,
): boolean {
  return (
    Math.abs(after / before - 1) > PRICE_JUMP &&
    !series.confirmedJumps?.has(day)
  );
}

/**
 * Sum of the daily returns of `days[1]` to the last of `days`; `days[0]`
 * only gives the first close.
 */
function sumOfReturns(
  input: ReturnInput & { firm: PriceSeries },
  days: readonly string[],
): ReturnMeasure {
  const { firm, market } = input;
  const closes = days.map((day) => closeOn(firm, day));
  const missing = closes.indexOf(null);
  if (missing >= 0)
    return result(input, { reason: whyNoPrice(firm, days[missing], input) });
  const own = closes as number[];
  const marketCloses = market ? days.map((day) => closeOn(market, day)) : null;
  if (marketCloses?.includes(null))
    return result(input, { reason: "missing-market-price" });
  if (own.every((c) => c === own[0]))
    return result(input, { reason: "stale-price" });
  let sum = 0;
  let marketSum = 0;
  for (let i = 1; i < days.length; i++) {
    if (daysBetween(days[i - 1], days[i]) > MAX_GAP_DAYS)
      return result(input, { reason: "trading-gap" });
    if (
      isOpenJump(firm, days[i], own[i - 1], own[i]) ||
      (market &&
        isOpenJump(market, days[i], marketCloses![i - 1]!, marketCloses![i]!))
    )
      return result(input, { reason: "possible-split" });
    sum += own[i] / own[i - 1] - 1;
    if (marketCloses) marketSum += marketCloses[i]! / marketCloses[i - 1]! - 1;
  }
  return result(input, {
    value: 100 * (sum - marketSum),
    own: 100 * sum,
    from: days[1],
    to: days[days.length - 1],
  });
}

/**
 * The trading day whose close stands for a quarter's end: the last one on or
 * before `day`. Null if none is known within 5 days.
 */
function closingDay(days: readonly string[], day: string): string | null {
  const known = days[indexFrom(days, addDays(day, 1)) - 1];
  const session = lastSession(day);
  const last = known && (!session || known > session) ? known : session;
  return last && daysBetween(last, day) <= MAX_PRICE_AGE_DAYS ? last : null;
}

/** Return over the fiscal quarter, end to end. Descriptive. */
function quarterReturn(
  input: ReturnInput & { firm: PriceSeries },
): ReturnMeasure {
  const { firm, market, previousEnd, periodEnd } = input;
  const days = input.tradingDays;
  const ends = [previousEnd, periodEnd].map(
    (end) => closingDay(days, end) ?? end,
  );
  const own = ends.map((day) => closeOn(firm, day));
  const missing = own.indexOf(null);
  if (missing >= 0)
    return result(input, { reason: whyNoPrice(firm, ends[missing], input) });
  // Both series on the same two days, or the difference means nothing.
  const other = market ? ends.map((day) => closeOn(market, day)) : null;
  if (other?.includes(null))
    return result(input, { reason: "missing-market-price" });
  const split = (s: PriceSeries): boolean => {
    const to = indexFrom(s.dates, ends[1]);
    for (let i = indexFrom(s.dates, ends[0]) + 1; i <= to; i++)
      if (isOpenJump(s, s.dates[i], s.closes[i - 1], s.closes[i])) return true;
    return false;
  };
  if (split(firm) || (market && split(market)))
    return result(input, { reason: "possible-split" });
  const change = (closes: ReadonlyArray<number | null>): number =>
    100 * (closes[1]! / closes[0]! - 1);
  return result(input, {
    value: change(own) - (other ? change(other) : 0),
    own: change(own),
    from: firm.dates[indexFrom(firm.dates, ends[0]) + 1],
    to: ends[1],
  });
}

/** The return of a chain-quarter in one window, or why there is none. */
export function windowReturn(
  window: ReturnWindow,
  input: ReturnInput,
): ReturnMeasure {
  const { firm, announcement, tradingDays: days } = input;
  if (!firm || firm.dates.length === 0)
    return result(input, { reason: "no-prices" });
  const withFirm = { ...input, firm };
  if (window === "quarter") return quarterReturn(withFirm);
  if (!announcement) return result(input, { reason: "no-announcement" });
  if (announcement.dayZeroBasis !== "prices")
    return result(input, {
      reason: whyNoPrice(firm, announcement.dayZero, input),
    });
  const zero = indexFrom(days, announcement.dayZero);
  const drift = window === "drift";
  const start =
    window === "runup"
      ? indexFrom(days, addDays(input.periodEnd, 1))
      : zero + (drift ? 2 : -1);
  const end = zero + (window === "runup" ? -2 : drift ? DRIFT_END : 1);
  if (start > end) return result(input, { reason: "window-empty" });
  if (start < 1) return result(input, { reason: "prices-start-late" });
  if (end >= days.length) {
    const last = tradingDayFrom(announcement, end - zero, days);
    return result(input, { reason: whyNoPrice(firm, last, input) });
  }
  const used = days.slice(start - 1, end + 1);
  if (
    window === "announcement" &&
    daysBetween(used[0], used[used.length - 1]) > MAX_GAP_DAYS
  )
    return result(input, { reason: "trading-gap" });
  const measure = sumOfReturns(withFirm, used);
  return drift && input.nextDayZero != null && input.nextDayZero <= days[end]
    ? { ...measure, nextReportInside: true }
    : measure;
}

/**
 * First day of a window: an image counts as known if it was published before
 * it. Null without a matched report. The fiscal quarter has no such day: its
 * images are taken during the window.
 */
export function windowStart(
  window: Exclude<ReturnWindow, "quarter">,
  input: Pick<ReturnInput, "periodEnd" | "announcement">,
  tradingDays: readonly string[],
): string | null {
  if (!input.announcement) return null;
  if (window === "runup") return addDays(input.periodEnd, 1);
  return tradingDayFrom(
    input.announcement,
    window === "drift" ? 2 : -1,
    tradingDays,
  );
}
