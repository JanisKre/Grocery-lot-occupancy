import { addDays, dayNumber, dayFromNumber, daysBetween } from "./dates";

/**
 * Fiscal quarters from a chain's quarter ends (the report dates of its 10-Q
 * and 10-K filings). The same rules as `FiscalCalendar` in
 * research/measurement/fill.py. `ends` is sorted, oldest first.
 */

/** Plausible length of a quarter, days; anything else is a missing filing. */
export const QUARTER_DAYS = [75, 125] as const;
/** Four quarters span 52 or 53 weeks; anything else is a gap. */
export const YEAR_DAYS = [357, 378] as const;

/** Only periods ending in the study's window enter a statistic. */
export const STUDY_WINDOW = ["2017-01-01", "2026-09-30"] as const;

/**
 * Index of the quarter that contains `day`: from the day after the previous
 * quarter's end to its own end, both included. Null outside the known
 * quarters, or where the length is implausible.
 */
export function quarterIndex(
  ends: readonly string[],
  day: string,
): number | null {
  let lo = 0;
  let hi = ends.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ends[mid] < day) lo = mid + 1;
    else hi = mid;
  }
  return isQuarter(ends, lo) ? lo : null;
}

/** Whether `index` is a quarter of plausible length with a known start. */
export function isQuarter(ends: readonly string[], index: number): boolean {
  if (index < 1 || index >= ends.length) return false;
  const length = daysBetween(ends[index - 1], ends[index]);
  return length >= QUARTER_DAYS[0] && length <= QUARTER_DAYS[1];
}

/** Index of the same quarter a year earlier, or null without one. */
export function yearEarlierIndex(
  ends: readonly string[],
  index: number,
): number | null {
  if (index < 4) return null;
  const span = daysBetween(ends[index - 4], ends[index]);
  return span >= YEAR_DAYS[0] && span <= YEAR_DAYS[1] ? index - 4 : null;
}

/** Calendar quarter of a fiscal quarter's midpoint, "2024Q1". */
export function calendarQuarterOf(previousEnd: string, end: string): string {
  const mid = dayFromNumber(
    Math.floor((dayNumber(addDays(previousEnd, 1)) + dayNumber(end)) / 2),
  );
  return `${mid.slice(0, 4)}Q${Math.ceil(Number(mid.slice(5, 7)) / 3)}`;
}

export function inStudyWindow(periodEnd: string): boolean {
  return periodEnd >= STUDY_WINDOW[0] && periodEnd <= STUDY_WINDOW[1];
}
