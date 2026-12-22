import i18n from "i18next";

/**
 * Numbers, dates and units in the interface language. Every value that may
 * be missing takes null and shows an en dash, never a zero.
 */

/** What stands for a missing value. */
export const MISSING = "–";
const MINUS = "\u2212";

export function uiLocale(): string {
  return i18n.language || "en";
}

export function num(
  n: number | undefined | null,
  maximumFractionDigits = 0,
): string {
  if (n == null) return MISSING;
  return new Intl.NumberFormat(uiLocale(), { maximumFractionDigits }).format(n);
}

/** A size with one decimal, always: "1.0", as the signed values show it. */
export function size(n: number): string {
  return new Intl.NumberFormat(uiLocale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(n));
}

/** A fixed number of decimals with a sign, "+2.3", "−1.0", "0.0". */
export function signed(n: number | undefined | null, digits = 1): string {
  if (n == null) return MISSING;
  const text = new Intl.NumberFormat(uiLocale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: "exceptZero",
  }).format(n);
  return text.replace("-", MINUS);
}

/** A value already in percent: 54.3 → "54.3%". */
export function percent(n: number | undefined | null, digits = 0): string {
  if (n == null) return MISSING;
  return new Intl.NumberFormat(uiLocale(), {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n / 100);
}

/** A return in percent with its sign: "+2.3%". */
export function signedPercent(
  n: number | undefined | null,
  digits = 1,
): string {
  if (n == null) return MISSING;
  return new Intl.NumberFormat(uiLocale(), {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: "exceptZero",
  })
    .format(n / 100)
    .replace("-", MINUS);
}

/**
 * A change in percentage points with its unit: "+2.3 pp", "+2,3 PP". The
 * space between them does not break: in a narrow column the unit stays.
 */
export function points(n: number | undefined | null, digits = 1): string {
  if (n == null) return MISSING;
  return i18n
    .t("units.points", { value: signed(n, digits) })
    .replaceAll(" ", "\u00a0");
}

function parseDay(value: string | number | Date): Date {
  if (value instanceof Date) return value;
  return new Date(
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? `${value}T00:00:00Z`
      : value,
  );
}

/**
 * A stored day ("2026-09-24") or timestamp as a medium date: "Sep 24, 2026",
 * "24.09.2026", "24 sept. 2026". Text that is no date is returned as it is.
 */
export function isoDate(
  value: string | number | Date | undefined | null,
): string {
  if (value == null || value === "") return MISSING;
  const date = parseDay(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const dateOnly = typeof value === "string" && value.length === 10;
  return date.toLocaleDateString(uiLocale(), {
    dateStyle: "medium",
    ...(dateOnly ? { timeZone: "UTC" } : {}),
  });
}

/** Two stored days as one range: "Aug 3 – Oct 29, 2026". */
export function dayRange(from: string, to: string): string {
  return new Intl.DateTimeFormat(uiLocale(), {
    dateStyle: "medium",
    timeZone: "UTC",
  }).formatRange(parseDay(from), parseDay(to));
}

/** Month and year of a stored day: "Sep 2026". */
export function monthYear(day: string): string {
  return parseDay(day.slice(0, 10)).toLocaleDateString(uiLocale(), {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * A capture date as exact as it is known: the day, the month or the year
 * alone, for survey dates that only stand for the flight season
 * (`capturePrecision`).
 */
export function captureDate(
  value: string | null,
  precision: "day" | "month" | "year" | null = "day",
): string {
  if (!value) return MISSING;
  if (precision === "year") return value.slice(0, 4);
  if (precision === "month") return monthYear(value);
  return isoDate(value.slice(0, 10));
}

/** A moment (timestamp) as medium date and short local time. */
export function formatDateTime(
  value: string | number | Date | undefined | null,
): string {
  if (value == null || value === "") return MISSING;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(uiLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
