import {
  HELD_OUT_FROM,
  OUTCOME_MEASURES,
  type OutcomeFileProblem,
  type OutcomeMeasure,
  type OutcomePreview,
} from "@shared/types";
import type { OutcomePoint } from "../../db/outcomes.repo";
import { findHeaderRow, headerKey, readDelimited } from "../io/table-text";

/**
 * Reads the CSV of reported outcomes. The format and the rules are those of
 * research/outcomes/validate.py; one set of cases is tested in both. A file
 * is taken as a whole or not at all, and a problem names rows, not values.
 */

const COLUMNS = {
  ticker: "ticker",
  periodEnd: "period_end",
  measure: "measure",
  value: "value",
  accession: "accession",
  downloadedOn: "downloaded_on",
} as const;
const KEYS = Object.values(COLUMNS).map(headerKey);

/** Smallest and largest value that is not a slip of the pen. */
const RANGES: Record<OutcomeMeasure, readonly [number, number]> = {
  transactions: [-100, 500],
  comparable_sales: [-100, 500],
  revenue_surprise: [-100, 100],
};

export interface OutcomeRow extends OutcomePoint {
  ticker: string;
  measure: OutcomeMeasure;
}

export interface OutcomeFile {
  preview: OutcomePreview;
  /** Empty when the file has a problem. */
  rows: OutcomeRow[];
}

function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return (
    !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text
  );
}

type Cells = Record<keyof typeof COLUMNS, string>;

function readRow(
  cells: Cells,
  periods: ReadonlyMap<string, readonly string[]>,
  today: string,
): OutcomeRow | OutcomeFileProblem {
  const { periodEnd, accession, downloadedOn } = cells;
  const ticker = cells.ticker.toUpperCase();
  const ends = periods.get(ticker);
  if (!ends) return "unknown-ticker";
  if (!isDay(periodEnd)) return "bad-date";
  if (!ends.includes(periodEnd)) return "unknown-quarter";
  const measure = OUTCOME_MEASURES.find((m) => m === cells.measure);
  if (!measure) return "unknown-measure";
  if (!/^[+-]?\d+(\.\d+)?$/.test(cells.value)) return "bad-value";
  const value = Number(cells.value);
  if (!Number.isFinite(value)) return "bad-value";
  const [low, high] = RANGES[measure];
  if (value < low || value > high) return "value-out-of-range";
  if (!/^\d{10}-\d{2}-\d{6}$/.test(accession)) return "bad-accession";
  if (!isDay(downloadedOn)) return "bad-date";
  if (downloadedOn > today) return "future-date";
  if (downloadedOn <= periodEnd) return "read-before-quarter-end";
  return { ticker, periodEnd, measure, value, accession, downloadedOn };
}

export function readOutcomeFile(
  content: string,
  periods: ReadonlyMap<string, readonly string[]>,
  today: string,
): OutcomeFile {
  const problems = new Map<
    OutcomeFileProblem,
    { row: number | null; rows: number }
  >();
  const report = (code: OutcomeFileProblem, row: number | null): void => {
    const known = problems.get(code);
    if (known) known.rows++;
    else problems.set(code, { row, rows: row == null ? 0 : 1 });
  };
  const score = (row: readonly string[]): number => {
    const names = new Set(row.map(headerKey));
    return KEYS.filter((key) => names.has(key)).length;
  };
  const matrix = readDelimited(content, score);
  const headerRow = matrix.length ? findHeaderRow(matrix, score) : 0;
  const names = (matrix[headerRow] ?? []).map(headerKey);
  const rows: OutcomeRow[] = [];
  if (KEYS.some((key) => !names.includes(key))) report("missing-column", null);
  else {
    const seen = new Set<string>();
    matrix.forEach((cells, i) => {
      if (i <= headerRow || !cells.some((cell) => cell.trim())) return;
      const at = (name: string): string =>
        cells[names.indexOf(headerKey(name))]?.trim() ?? "";
      const found = readRow(
        {
          ticker: at(COLUMNS.ticker),
          periodEnd: at(COLUMNS.periodEnd),
          measure: at(COLUMNS.measure),
          value: at(COLUMNS.value),
          accession: at(COLUMNS.accession),
          downloadedOn: at(COLUMNS.downloadedOn),
        },
        periods,
        today,
      );
      if (typeof found === "string") return report(found, i + 1);
      const key = `${found.ticker} ${found.periodEnd} ${found.measure}`;
      if (seen.has(key)) report("duplicate", i + 1);
      seen.add(key);
      rows.push(found);
    });
    if (rows.length === 0 && problems.size === 0) report("no-rows", null);
  }
  const days = rows.map((r) => r.periodEnd).sort();
  return {
    preview: {
      problems: [...problems].map(([code, found]) => ({ code, ...found })),
      values: rows.length,
      chains: new Set(rows.map((r) => r.ticker)).size,
      heldOut: rows.filter((r) => r.periodEnd >= HELD_OUT_FROM).length,
      from: days[0] ?? null,
      to: days.at(-1) ?? null,
    },
    rows: problems.size > 0 ? [] : rows,
  };
}
