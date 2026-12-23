import type { BrowserWindow } from "electron";
import type {
  ExportTableRequest,
  ExportTableResult,
  Language,
} from "@shared/types";
import { saveWithDialog } from "../io/save-dialog";
import { writeXlsx } from "../io/xlsx-write";
import { requireWatchlist } from "../watchlists/watchlists.service";
import { tableRows, type Cell, type Table } from "./table-rows";
import {
  FILE_TEXT,
  LIMITATION_TEXT,
  MEASURE_TEXT,
  ROWS_TEXT,
  headerText,
  type Column,
} from "./texts";

/**
 * Tables for work outside the app. Counts from Esri's images are left out
 * unless asked for: every figure is computed again from the other images.
 * Prices are never written (the providers do not allow it).
 */

export interface TableExport {
  table: Table;
  withheld: number;
}

/** Whether a row says anything about cars; store rows may only list the store. */
function hasFigures(table: Table, key: string): boolean {
  const row = table.rows.get(key);
  return row != null && row.latestCount !== null;
}

export async function buildTable(
  request: ExportTableRequest,
): Promise<TableExport> {
  const all = await tableRows(request, { clearedOnly: false });
  if (request.includePilotOnly) return { table: all, withheld: 0 };
  const cleared = await tableRows(request, { clearedOnly: true });
  const lost = [...all.rows.keys()].filter(
    (key) => hasFigures(all, key) && !hasFigures(cleared, key),
  );
  for (const key of lost) cleared.rows.delete(key);
  return { table: cleared, withheld: lost.length };
}

/** A text a spreadsheet would run as a formula gets a quote in front. */
function cellText(value: Cell | undefined): string {
  if (value == null) return "";
  if (typeof value !== "string") return String(value);
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function aboutLines(
  { table, withheld }: TableExport,
  locale: Language,
): string[] {
  const { limitations, measure } = table.provenance;
  return [
    `${FILE_TEXT.withheld[locale]}: ${withheld}`,
    `${headerText("measure", locale)}: ${MEASURE_TEXT[measure][locale]}`,
    ...limitations.map((code) => LIMITATION_TEXT[code][locale]),
    FILE_TEXT.noForecast[locale],
  ];
}

/** One flat table: what the Excel file says apart is a last column here. */
export function toCsv(result: TableExport, locale: Language): string {
  const { rows } = result.table;
  const columns: Column[] = [...result.table.columns, "withheld"];
  const line = (cells: string[]): string =>
    cells
      .map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
      .join(",");
  return `\uFEFF${[
    line(columns.map((c) => headerText(c, locale))),
    ...[...rows.values()].map((row) =>
      line(
        columns.map((c) =>
          cellText(c === "withheld" ? result.withheld : row[c]),
        ),
      ),
    ),
  ].join("\r\n")}\r\n`;
}

export function toXlsx(result: TableExport, locale: Language): Uint8Array {
  const { columns, rows } = result.table;
  const cell = (value: Cell | undefined): Cell =>
    typeof value === "string" ? cellText(value) : (value ?? null);
  return writeXlsx([
    {
      name: FILE_TEXT.data[locale],
      header: true,
      rows: [
        columns.map((c) => headerText(c, locale)),
        ...[...rows.values()].map((row) =>
          columns.map((c: Column) => cell(row[c])),
        ),
      ],
      widths: columns.map((c) =>
        Math.min(40, Math.max(12, headerText(c, locale).length + 2)),
      ),
    },
    {
      name: FILE_TEXT.about[locale],
      rows: aboutLines(result, locale).map((text) => [text]),
      widths: [100],
    },
  ]);
}

export async function exportTable(
  window: BrowserWindow | null,
  request: ExportTableRequest,
): Promise<ExportTableResult> {
  const { format, locale, rows: kind } = request;
  const result = await buildTable(request);
  const rows = result.table.rows.size;
  if (rows === 0) return { path: null, rows: 0, withheld: result.withheld };
  const { name } = requireWatchlist(request.watchlistId);
  const day = new Date().toISOString().slice(0, 10);
  const path = await saveWithDialog(
    window,
    `${name} - ${ROWS_TEXT[kind][locale]} ${day}`,
    format === "csv"
      ? { name: "CSV", extension: "csv" }
      : { name: "Excel", extension: "xlsx" },
    format === "csv" ? toCsv(result, locale) : toXlsx(result, locale),
  );
  return { path, rows: path ? rows : 0, withheld: result.withheld };
}
