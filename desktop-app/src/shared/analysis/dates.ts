/**
 * Calendar days as "YYYY-MM-DD" strings (they sort by date), and the time in
 * New York, which decides on which day the market could react to a report.
 */

const DAY_MS = 86_400_000;

/** Days since 1970-01-01. */
export function dayNumber(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / DAY_MS;
}

export function dayFromNumber(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  return dayFromNumber(dayNumber(day) + days);
}

/** The same day of a later month, or that month's last day. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  const [y, m] = [first.getUTCFullYear(), first.getUTCMonth()];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return isoDay(y, m + 1, Math.min(date, last));
}

/** Calendar days from `from` to `to`. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** The day itself, or the next Monday for a Saturday or Sunday. */
export function weekdayFrom(day: string): string {
  const w = weekday(day);
  return w === 6 ? addDays(day, 2) : w === 0 ? addDays(day, 1) : day;
}

/** `steps` weekdays after (or before) a weekday; holidays are not known. */
export function addWeekdays(day: string, steps: number): string {
  const step = Math.sign(steps);
  let out = day;
  for (let left = Math.abs(steps); left > 0;) {
    out = addDays(out, step);
    if (weekday(out) !== 0 && weekday(out) !== 6) left--;
  }
  return out;
}

const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Date and time in New York of a UTC timestamp, daylight saving included. */
export function easternTime(utc: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    EASTERN.formatToParts(new Date(utc)).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

// --- US holidays on which stores close ------------------------------------------

/** Easter Sunday (Gregorian). */
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return isoDay(year, month, day);
}

export function isoDay(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The nth `wanted` weekday (0 = Sunday) of a month. */
export function nthWeekday(
  year: number,
  month: number,
  wanted: number,
  n: number,
): string {
  const first = isoDay(year, month, 1);
  return addDays(first, ((wanted - weekday(first) + 7) % 7) + 7 * (n - 1));
}

/** The last `wanted` weekday of a month. */
export function lastWeekday(
  year: number,
  month: number,
  wanted: number,
): string {
  const last = addDays(
    month === 12 ? isoDay(year + 1, 1, 1) : isoDay(year, month + 1, 1),
    -1,
  );
  return addDays(last, -((weekday(last) - wanted + 7) % 7));
}
