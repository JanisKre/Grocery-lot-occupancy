import { readXlsxSheets } from "./xlsx-read";

/**
 * Reads CSV, TSV and XLSX into rows of cell texts. What the columns mean is
 * up to the caller (`store-import.ts`, `prices/price-file.ts`).
 */

/** Rows searched for the header (title and note lines may come first). */
const HEADER_SEARCH_ROWS = 20;

/** Tells how many known columns a row names; 0: it is no header. */
export type HeaderScore = (row: readonly string[]) => number;

/** Header text without case, accents, spaces and punctuation. */
export function headerKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Index of the header row: the first of the top rows that names the most
 * known columns. Files often start with a title or a note. Falls back to
 * the first row that is not blank.
 */
export function findHeaderRow(
  matrix: readonly string[][],
  score: HeaderScore,
): number {
  let best = Math.max(
    0,
    matrix.findIndex((row) => row.some((cell) => cell.trim())),
  );
  let bestScore = 0;
  matrix.slice(0, HEADER_SEARCH_ROWS).forEach((row, i) => {
    const s = score(row);
    if (s > bestScore) {
      best = i;
      bestScore = s;
    }
  });
  return best;
}

/** Repeated (or empty) column names get a number: "Name", "Name (2)". */
export function uniqueColumnNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  const taken = new Set(names);
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    if (count === 1) return name;
    let candidate = `${name} (${count})`;
    for (let n = count + 1; taken.has(candidate); n++)
      candidate = `${name} (${n})`;
    taken.add(candidate);
    return candidate;
  });
}

/** Rows of a CSV or TSV text, each at its line number in the file. */
export function readDelimited(content: string, score: HeaderScore): string[][] {
  // "\r\n", "\n" and a lone "\r" end a line; blank lines stay, so row
  // numbers match the file.
  const lines = content.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  if (lines.every((l) => l.trim().length === 0)) return [];
  return splitRecords(lines.join("\n"), chooseDelimiter(lines, score));
}

/**
 * The cell texts of the workbook's sheet with the clearest header (a
 * "Notes" sheet may come first), rows at their sheet row numbers, blank
 * ones included. Runs in its own process (`xlsx-import.worker.ts`).
 */
export async function readWorkbook(
  xlsx: Buffer,
  score: HeaderScore,
): Promise<string[][]> {
  let best: { matrix: string[][]; score: number } | null = null;
  for (const sheet of readXlsxSheets(xlsx)) {
    const matrix = sheet.read();
    const header = matrix[findHeaderRow(matrix, score)];
    const found = header ? score(header) : 0;
    if (!best || found > best.score) best = { matrix, score: found };
  }
  return best?.matrix ?? [];
}

/**
 * The delimiter that makes some top line read as column names (a title line
 * above the header has none); without any known header, the most frequent
 * delimiter of the first non-empty line.
 */
function chooseDelimiter(lines: string[], score: HeaderScore): string {
  const top = lines.filter((l) => l.trim()).slice(0, HEADER_SEARCH_ROWS);
  let best: { delimiter: string; fields: number } | null = null;
  for (const delimiter of ["\t", ";", ","]) {
    const fields = Math.max(
      0,
      ...top.map((line) => score(splitLine(line, delimiter))),
    );
    if (fields > 0 && (!best || fields > best.fields))
      best = { delimiter, fields };
  }
  if (best) return best.delimiter;
  const counts = ["\t", ";", ","].map(
    (d) => [d, (top[0] ?? "").split(d).length] as const,
  );
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 1 ? counts[0][0] : ",";
}

const isSpaceOrTab = (ch: string): boolean => ch === " " || ch === "\t";

/**
 * A cell's line breaks, with the spaces and tabs around them, as ", ".
 * Written as loops: the pattern `[ \t]*\n[ \t]*` backtracks over every
 * run of spaces that no line break follows.
 */
function joinCellLines(cell: string): string {
  if (!cell.includes("\n")) return cell;
  const lines = cell.split("\n");
  return lines
    .map((part, index) => {
      let start = 0;
      let end = part.length;
      if (index > 0) while (start < end && isSpaceOrTab(part[start])) start++;
      if (index < lines.length - 1)
        while (end > start && isSpaceOrTab(part[end - 1])) end--;
      return part.slice(start, end);
    })
    .join(", ");
}

function splitLine(line: string, delimiter: string): string[] {
  return tokenize(line, delimiter)?.[0] ?? [line];
}

/**
 * Records of a CSV text, each at the index of the line it starts on, so row
 * numbers in the report still match the file. A quoted cell may span lines
 * (an address exported from Excel); the lines it continues on stay empty
 * and are skipped like blank lines. An unbalanced quote would swallow the
 * rest of the file into one cell, so then each line is read on its own.
 */
function splitRecords(text: string, delimiter: string): string[][] {
  const records = tokenize(text, delimiter);
  if (records) return records;
  return text.split("\n").map((line) => splitLine(line, delimiter));
}

/**
 * RFC 4180 reading: a cell that starts with `"` is quoted, `""` inside it
 * is one quote, delimiters and line breaks inside it are text. Line breaks
 * inside a cell become ", ", so a multi-line address reads as one line.
 * Returns null when a quote is never closed.
 */
function tokenize(text: string, delimiter: string): string[][] | null {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  // Whether `cell` holds nothing but white space so far. Kept as a flag:
  // asking `cell.trim()` at every quote, or matching a pattern against a
  // long run of spaces, takes time quadratic in the cell's length, and a
  // file of one megabyte would stall the app for minutes.
  let blank = true;
  let inQuotes = false;
  let line = 0;
  let startLine = 0;
  const add = (ch: string): void => {
    cell += ch;
    if (blank && ch.trim() !== "") blank = false;
  };
  const endCell = (): void => {
    row.push(joinCellLines(cell));
    cell = "";
    blank = true;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          add('"');
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch === "\n") {
        line++;
        add(ch);
      } else if (ch !== "\r") {
        add(ch);
      }
    } else if (ch === '"' && blank) {
      cell = "";
      inQuotes = true;
    } else if (ch === delimiter) {
      endCell();
    } else if (ch === "\n") {
      endCell();
      records[startLine] = row;
      row = [];
      line++;
      startLine = line;
    } else if (ch !== "\r") {
      add(ch);
    }
  }
  if (inQuotes) return null;
  endCell();
  records[startLine] = row;
  for (let i = 0; i < records.length; i++) records[i] ??= [];
  return records;
}
