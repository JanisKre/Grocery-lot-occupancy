import {
  HELD_OUT_FROM,
  PRICE_JUMP,
  type PriceColumns,
  type PriceFileProblem,
  type PriceJump,
  type PricePreview,
} from "@shared/types";
import {
  findHeaderRow,
  headerKey,
  readDelimited,
  uniqueColumnNames,
} from "../io/table-text";

/**
 * Reads a CSV of daily closes. A file is taken as a whole or not at all: one
 * date that cannot be read may mean that every date is read wrongly.
 */

const DATE_HEADERS = ["date", "datum", "day", "timestamp", "time", "tag"];
const CLOSE_HEADERS = [
  "close",
  "closelast",
  "closingprice",
  "closeprice",
  "last",
  "price",
  "schluss",
  "schlusskurs",
  "kurs",
  "cloture",
  "cours",
];
const ADJUSTED_HEADERS = [
  "adjclose",
  "adjustedclose",
  "adjcloseprice",
  "adjclosing",
  "closeadj",
  "closeadjusted",
  "adjusted",
];
const HEADERS = [DATE_HEADERS, CLOSE_HEADERS, ADJUSTED_HEADERS];

function headerScore(row: readonly string[]): number {
  const keys = new Set(row.map(headerKey));
  return HEADERS.filter((names) => names.some((n) => keys.has(n))).length;
}

export type PricePoint = [day: string, close: number];

export interface PriceFile {
  preview: PricePreview;
  /** Oldest first; empty when the file has a problem. */
  points: PricePoint[];
}

type Problems = Map<PriceFileProblem, { row: number | null; rows: number }>;

export function readPriceFile(
  content: string,
  chosen: PriceColumns | null,
  today: string,
): PriceFile {
  const problems: Problems = new Map();
  const report = (code: PriceFileProblem, row: number | null): void => {
    const known = problems.get(code);
    if (known) known.rows++;
    else problems.set(code, { row, rows: row == null ? 0 : 1 });
  };
  const matrix = readDelimited(content, headerScore);
  const headerRow = matrix.length ? findHeaderRow(matrix, headerScore) : 0;
  const headers = uniqueColumnNames(
    (matrix[headerRow] ?? []).map((h) => h.trim()),
  );
  const columns = chosen ?? guessColumns(headers);
  const at = (name: string | null): number =>
    name == null ? -1 : headers.indexOf(name.trim());
  const dateAt = at(columns.date || null);
  const priceAt = at(columns.adjusted ?? columns.close);
  if (matrix.length > 0) {
    if (dateAt < 0) report("no-date-column", null);
    if (priceAt < 0) report("no-price-column", null);
  }

  const rows = matrix.flatMap((cells, i) =>
    i > headerRow && cells.some((cell) => cell.trim())
      ? [
          {
            row: i + 1,
            date: cells[dateAt]?.trim() ?? "",
            price: cells[priceAt]?.trim() ?? "",
          },
        ]
      : [],
  );
  if (rows.length === 0) report("no-rows", null);

  let points: PricePoint[] = [];
  if (problems.size === 0) {
    const readDate = dateReader(rows.map((r) => r.date));
    const readPrice = priceReader(rows.map((r) => r.price));
    const seen = new Set<string>();
    for (const { row, date, price } of rows) {
      const day = readDate(date);
      const close = readPrice(price);
      if (day === "ambiguous") report("ambiguous-date", row);
      else if (!day) report("bad-date", row);
      else if (day > today) report("future-date", row);
      else if (seen.has(day)) report("duplicate-date", row);
      else if (close == null) report("bad-price", row);
      else if (close <= 0) report("price-not-positive", row);
      else points.push([day, close]);
      if (day) seen.add(day);
    }
    points.sort(([a], [b]) => (a < b ? -1 : 1));
  }
  const jumps = priceJumps(points).map((jump) => jump.day);
  const inSample = jumps.filter((day) => day < HELD_OUT_FROM);
  const heldOutJumps = jumps.length - inSample.length;
  const preview: PricePreview = {
    headers: headers.slice(0, 200),
    columns: dateAt < 0 ? null : columns,
    problems: [...problems].map(([code, found]) => ({ code, ...found })),
    days: points.length,
    from: points[0]?.[0] ?? null,
    to: points.at(-1)?.[0] ?? null,
    adjusted: columns.adjusted != null && priceAt >= 0,
    jumps: inSample.slice(0, 50),
    ...(heldOutJumps > 0 && { heldOutJumps }),
  };
  if (problems.size > 0) points = [];
  return { preview, points };
}

/** Largest difference between two sizes of the same jump, points. */
const SAME_JUMP = 0.1;

/**
 * Every day whose close jumped. One the user confirmed in the series this
 * one replaces stays confirmed while its size is the same.
 */
export function priceJumps(
  points: readonly PricePoint[],
  before: readonly PriceJump[] = [],
): PriceJump[] {
  const confirmed = new Map(
    before.filter((j) => j.confirmed).map((j) => [j.day, j.percent]),
  );
  return points.flatMap(([day, close], i): PriceJump[] => {
    const move = i > 0 ? close / points[i - 1][1] - 1 : 0;
    if (Math.abs(move) <= PRICE_JUMP) return [];
    const percent = Number((100 * move).toFixed(2));
    const known = confirmed.get(day);
    return [
      {
        day,
        percent,
        confirmed: known != null && Math.abs(known - percent) <= SAME_JUMP,
      },
    ];
  });
}

function guessColumns(headers: readonly string[]): PriceColumns {
  const find = (names: readonly string[]): string | null =>
    headers.find((h) => names.includes(headerKey(h))) ?? null;
  return {
    date: find(DATE_HEADERS) ?? "",
    close: find(CLOSE_HEADERS),
    adjusted: find(ADJUSTED_HEADERS),
  };
}

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

function isoDay(year: string, month: number, day: number): string | null {
  const text = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === text
    ? text
    : null;
}

/**
 * Reads the dates of one file. "03/04/2024" fits two orders: the other
 * dates of the file decide which one it is, and if none does, no date is
 * read. Years with two digits are refused.
 */
function dateReader(
  dates: readonly string[],
): (text: string) => string | "ambiguous" | null {
  const slashed = dates.flatMap((d) => {
    const m = /^(\d{1,2})[/-](\d{1,2})[/-]\d{4}\b/.exec(d);
    return m ? [[Number(m[1]), Number(m[2])]] : [];
  });
  const dayFirst = slashed.some(([a]) => a > 12);
  const monthFirst = slashed.some(([, b]) => b > 12);
  return (text) => {
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T ])/.exec(text);
    if (m) return isoDay(m[1], Number(m[2]), Number(m[3]));
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
    if (m) return isoDay(m[1], Number(m[2]), Number(m[3]));
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:$| )/.exec(text);
    if (m) return isoDay(m[3], Number(m[2]), Number(m[1]));
    m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:$| )/.exec(text);
    if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      if (dayFirst && monthFirst) return null;
      if (!dayFirst && !monthFirst && a !== b) return "ambiguous";
      return dayFirst ? isoDay(m[3], b, a) : isoDay(m[3], a, b);
    }
    m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/.exec(text);
    if (m)
      return isoDay(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2]));
    m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*\.?[ -](\d{4})$/.exec(text);
    if (m)
      return isoDay(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]));
    return null;
  };
}

/** Reads prices; the file's own values tell a decimal comma. */
function priceReader(
  prices: readonly string[],
): (text: string) => number | null {
  const bare = (text: string): string => text.replace(/[$€£\s]/g, "");
  const values = prices.map(bare);
  const hasPoint = values.some((v) => /\.\d+$/.test(v) && !/,\d+$/.test(v));
  const decimalComma =
    !hasPoint && values.some((v) => /,\d+$/.test(v) && !/,\d{3}$/.test(v));
  return (text) => {
    const value = bare(text);
    const plain = decimalComma
      ? value.replace(/\./g, "").replace(",", ".")
      : value.replace(/,(?=\d{3}(\D|$))/g, "");
    return /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
  };
}
