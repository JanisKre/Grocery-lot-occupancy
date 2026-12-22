import type { Announcement } from "../types";
import {
  addDays,
  addWeekdays,
  daysBetween,
  easternTime,
  weekdayFrom,
} from "./dates";

/**
 * When the market could first react to a quarterly report, and which report
 * belongs to which fiscal quarter.
 */

/** The regular session ends at 16:00 in New York. */
const MARKET_CLOSE = "16:00";

/** A report comes 1 to 75 days after the quarter's end. */
export const REPORT_DAYS = [1, 75] as const;

/** An 8-K with item 2.02 (results of operations). */
export interface Filing {
  accession: string;
  /** Acceptance time, UTC. */
  acceptedAt: string;
}

/** First index with `days[index] >= day`. */
export function indexFrom(days: readonly string[], day: string): number {
  let lo = 0;
  let hi = days.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (days[mid] < day) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Day 0: the acceptance day in New York, or the next trading day if the
 * report was accepted at 16:00 or later or on a day without trading.
 * `tradingDays` are the dates of a price series, oldest first; where they do
 * not reach, weekdays stand in and holidays are not known.
 */
export function announcementOf(
  filing: Filing,
  tradingDays: readonly string[],
): Announcement {
  const { date, time } = easternTime(filing.acceptedAt);
  const afterClose = time >= MARKET_CLOSE;
  const earliest = afterClose ? addDays(date, 1) : date;
  const covered =
    tradingDays.length > 0 &&
    tradingDays[0] <= earliest &&
    earliest <= tradingDays[tradingDays.length - 1];
  return {
    accession: filing.accession,
    acceptedAt: filing.acceptedAt,
    easternDate: date,
    easternTime: time,
    afterClose,
    dayZero: covered
      ? tradingDays[indexFrom(tradingDays, earliest)]
      : weekdayFrom(earliest),
    dayZeroBasis: covered ? "prices" : "weekdays",
  };
}

/** Filings accepted 1 to 75 days after the quarter's end, oldest first. */
export function filingsFor(
  filings: readonly Filing[],
  periodEnd: string,
): Filing[] {
  return filings
    .filter((f) => {
      const days = daysBetween(periodEnd, easternTime(f.acceptedAt).date);
      return days >= REPORT_DAYS[0] && days <= REPORT_DAYS[1];
    })
    .sort((a, b) => a.acceptedAt.localeCompare(b.acceptedAt));
}

/** The trading day `steps` away from day 0. */
export function tradingDayFrom(
  announcement: Announcement,
  steps: number,
  tradingDays: readonly string[],
): string {
  if (announcement.dayZeroBasis === "prices") {
    const day =
      tradingDays[indexFrom(tradingDays, announcement.dayZero) + steps];
    if (day) return day;
  }
  return addWeekdays(announcement.dayZero, steps);
}
