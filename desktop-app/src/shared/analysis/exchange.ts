import {
  addDays,
  easter,
  isoDay,
  lastWeekday,
  nthWeekday,
  weekday,
} from "./dates";

/**
 * The days on which the New York Stock Exchange trades, so that a day
 * missing from a price series is noticed instead of shifting a window.
 *
 * Holidays and how they move off a weekend: https://www.nyse.com/markets/hours-calendars
 * (read on 22 December 2026). A day is only added to what the price series
 * show, never taken from them: a closure missing here costs a return, it
 * does not make a wrong one.
 */

/** First year with a complete list of special closures. */
const FIRST_YEAR = 2015;

/** Full-day closures outside the rules. None is known for other years. */
const SPECIAL_CLOSURES = new Set([
  // Day of mourning for George H. W. Bush:
  // https://fortune.com/2018/12/01/nyse-closed-wednesday-bush/
  "2018-12-05",
  // Day of mourning for Jimmy Carter:
  // https://sifma.org/resources/unscheduled-close-market-matrix
  "2025-01-09",
]);

/** A holiday on a Sunday is kept on Monday, one on a Saturday on Friday. */
function observed(day: string): string {
  const w = weekday(day);
  return w === 0 ? addDays(day, 1) : w === 6 ? addDays(day, -1) : day;
}

function holidays(year: number): Set<string> {
  const newYear = isoDay(year, 1, 1);
  return new Set([
    // On a Saturday it is not kept: the Friday belongs to the old year.
    ...(weekday(newYear) === 6 ? [] : [observed(newYear)]),
    nthWeekday(year, 1, 1, 3), // Martin Luther King, Jr. Day
    nthWeekday(year, 2, 1, 3), // Washington's Birthday
    addDays(easter(year), -2), // Good Friday
    lastWeekday(year, 5, 1), // Memorial Day
    // Juneteenth, kept since 2022:
    // https://fidelity.com/learning-center/smart-money/stock-market-holidays
    ...(year >= 2022 ? [observed(isoDay(year, 6, 19))] : []),
    observed(isoDay(year, 7, 4)),
    nthWeekday(year, 9, 1, 1), // Labor Day
    nthWeekday(year, 11, 4, 4), // Thanksgiving
    observed(isoDay(year, 12, 25)),
  ]);
}

const years = new Map<number, readonly string[]>();

function sessionsOf(year: number): readonly string[] {
  const held = years.get(year);
  if (held) return held;
  const closed = holidays(year);
  const days: string[] = [];
  for (let day = isoDay(year, 1, 1); day <= isoDay(year, 12, 31);) {
    if (
      weekday(day) % 6 !== 0 &&
      !closed.has(day) &&
      !SPECIAL_CLOSURES.has(day)
    )
      days.push(day);
    day = addDays(day, 1);
  }
  years.set(year, days);
  return days;
}

/** Trading days from `from` to `to`, both included; none before 2015. */
export function sessionsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const last = Number(to.slice(0, 4));
  for (
    let year = Math.max(FIRST_YEAR, Number(from.slice(0, 4)));
    year <= last;
    year++
  )
    out.push(...sessionsOf(year).filter((day) => day >= from && day <= to));
  return out;
}

/** The last trading day on or before `day`; null before 2015. */
export function lastSession(day: string): string | null {
  return sessionsBetween(addDays(day, -10), day).at(-1) ?? null;
}
