import { posix } from "node:path";
import { attribute, parseXml, xmlText, type XmlAttributes } from "./xml-tokens";
import { ZIP_MAX_TOTAL_BYTES, ZipLimitError, readZipEntries } from "./zip";

/**
 * Reads the cell texts of an XLSX workbook: the app's own reader, built on
 * `zip.ts` and `xml-tokens.ts`. It knows what an import needs and nothing
 * else: which sheets there are, the text of every cell (shared and inline
 * strings, rich text, numbers, booleans, errors, the cached result of a
 * formula, dates by their number format, a link without a label) and the
 * row each cell stands in. Styles, drawings, formulas, macros and external
 * links are never opened.
 *
 * A workbook is foreign input. Only the parts named by the workbook are
 * inflated, each within the limits of `zip.ts`, and a sheet may not claim
 * more rows, columns or cells than the limits below.
 */

/** Excel's own grid: rows 1 to 1,048,576 and columns A to XFD. */
export const XLSX_MAX_ROWS = 1_048_576;
export const XLSX_MAX_COLUMNS = 16_384;
/**
 * Cells one sheet may spread over, empty ones counted: a single cell in
 * column XFD makes its row 16,384 cells wide, so a small file could
 * otherwise ask for a table of billions.
 */
export const XLSX_MAX_CELLS = 10_000_000;

/** The workbook asks for more than this reader gives. */
export class XlsxLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XlsxLimitError";
  }
}

export interface XlsxSheet {
  name: string;
  /** Cell texts, rows at their sheet row numbers (row 1 is index 0). */
  read: () => string[][];
}

const DAY_MS = 24 * 3600 * 1000;
/** Days from Excel's day 0 (1899-12-30) to 1970-01-01. */
const EPOCH_SERIAL = 25569;
/** Days between the 1900 and the 1904 date system. */
const DATE_1904_OFFSET = 1462;

/**
 * Number formats Excel defines without writing them into the file and that
 * show a date or a time: 14-22 and 45-47 everywhere, 27-36 and 50-58 in
 * East Asian locales.
 */
function isBuiltInDateFormat(id: number): boolean {
  return (
    (id >= 14 && id <= 22) ||
    (id >= 27 && id <= 36) ||
    (id >= 45 && id <= 47) ||
    (id >= 50 && id <= 58)
  );
}

/**
 * Whether a format code shows a date or a time: it has a date letter left
 * once quoted text, bracketed parts (colours, conditions, locales, but also
 * elapsed time such as `[h]`), escaped characters and padding are removed.
 */
export function isDateFormat(code: string): boolean {
  let rest = "";
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"') {
      const end = code.indexOf('"', i + 1);
      i = end < 0 ? code.length : end + 1;
    } else if (ch === "[") {
      const end = code.indexOf("]", i + 1);
      // `[h]`, `[mm]`, `[s]`: elapsed hours, minutes, seconds.
      if (end > 0 && /^\[(h+|m+|s+)\]$/i.test(code.slice(i, end + 1)))
        return true;
      i = end < 0 ? code.length : end + 1;
    } else if (ch === "\\" || ch === "_" || ch === "*") {
      i += 2;
    } else {
      rest += ch;
      i++;
    }
  }
  return /[ymdhsb]/i.test(rest.replace(/General/gi, ""));
}

/** A date cell as text: the day alone at midnight, else day and time (UTC). */
function dateText(serial: number, date1904: boolean): string {
  const date = new Date(
    Math.round(
      (serial - EPOCH_SERIAL + (date1904 ? DATE_1904_OFFSET : 0)) * DAY_MS,
    ),
  );
  if (Number.isNaN(date.getTime())) return "";
  const iso = date.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
}

/** `_x000D_` and the like: how SpreadsheetML writes control characters. */
function unescapeText(text: string): string {
  return text.includes("_x")
    ? text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      )
    : text;
}

const isTrue = (value: string | undefined): boolean =>
  value === "1" || value === "true";

/** "BC12" → 55 (column BC, counted from 1); 0 when there are no letters. */
function columnOf(reference: string): number {
  let column = 0;
  for (let i = 0; i < reference.length; i++) {
    const code = reference.charCodeAt(i) & ~0x20; // upper case
    if (code < 65 || code > 90) break;
    column = column * 26 + (code - 64);
    if (column > XLSX_MAX_COLUMNS)
      throw new XlsxLimitError("A cell lies beyond the last column");
  }
  return column;
}

interface Relationship {
  type: string;
  target: string;
  external: boolean;
}

/** The parts of the package, inflated on demand and within the total limit. */
class Package {
  private readonly parts = new Map<string, () => Buffer>();
  private inflated = 0;

  constructor(xlsx: Buffer) {
    for (const entry of readZipEntries(xlsx))
      this.parts.set(Package.key(entry.name), entry.read);
  }

  /** Part names do not differ by case, and a leading "/" means the same. */
  private static key(name: string): string {
    return name.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  }

  has(name: string): boolean {
    return this.parts.has(Package.key(name));
  }

  text(name: string): string | null {
    const read = this.parts.get(Package.key(name));
    if (!read) return null;
    const data = read();
    this.inflated += data.length;
    if (this.inflated > ZIP_MAX_TOTAL_BYTES)
      throw new ZipLimitError("ZIP archive unpacks to too much data");
    return xmlText(data);
  }

  /** The relationships of a part, by id. Targets are full part names. */
  relationships(part: string): Map<string, Relationship> {
    const found = new Map<string, Relationship>();
    const dir = posix.dirname(part);
    const xml = this.text(
      posix.join(dir, "_rels", `${posix.basename(part)}.rels`),
    );
    if (xml === null) return found;
    parseXml(xml, {
      open: (name, attributes) => {
        if (name !== "Relationship") return;
        const id = attributes.Id;
        const target = attributes.Target;
        if (id === undefined || target === undefined) return;
        const external = attributes.TargetMode === "External";
        found.set(id, {
          type: attributes.Type ?? "",
          external,
          // Relative to the part's folder, or absolute within the package.
          target: external
            ? target
            : target.startsWith("/")
              ? posix.normalize(target.slice(1))
              : posix.normalize(posix.join(dir, target)),
        });
      },
      close: () => undefined,
      text: () => undefined,
    });
    return found;
  }
}

/** The first relationship of a kind ("…/relationships/worksheet"). */
function ofType(
  relationships: Map<string, Relationship>,
  kind: string,
): Relationship | undefined {
  for (const relationship of relationships.values())
    if (relationship.type.endsWith(`/${kind}`)) return relationship;
  return undefined;
}

/** The texts of the shared string table, rich text joined, readings left out. */
function readSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let item: string | null = null;
  let phonetic = 0;
  let inText = false;
  parseXml(xml, {
    open: (name) => {
      if (name === "si") item = "";
      else if (name === "rPh") phonetic++;
      else if (name === "t") inText = item !== null && phonetic === 0;
    },
    close: (name) => {
      if (name === "si") {
        strings.push(unescapeText(item ?? ""));
        item = null;
      } else if (name === "rPh") phonetic = Math.max(0, phonetic - 1);
      else if (name === "t") inText = false;
    },
    text: (text) => {
      if (inText && item !== null) item += text;
    },
  });
  return strings;
}

/** For every cell style (the index a cell's `s` names): does it show a date? */
function readDateStyles(xml: string): boolean[] {
  const custom = new Map<number, boolean>();
  const styles: boolean[] = [];
  let inCellFormats = false;
  parseXml(xml, {
    open: (name, attributes) => {
      if (name === "numFmt") {
        const id = Number.parseInt(attributes.numFmtId ?? "", 10);
        if (Number.isInteger(id))
          custom.set(id, isDateFormat(attributes.formatCode ?? ""));
      } else if (name === "cellXfs") inCellFormats = true;
      else if (name === "xf" && inCellFormats) {
        const id = Number.parseInt(attributes.numFmtId ?? "0", 10);
        styles.push(custom.get(id) ?? isBuiltInDateFormat(id));
      }
    },
    close: (name) => {
      if (name === "cellXfs") inCellFormats = false;
    },
    text: () => undefined,
  });
  return styles;
}

interface SheetContext {
  strings: readonly string[];
  dateStyles: readonly boolean[];
  date1904: boolean;
  /** Link targets of this sheet by relationship id, read when first needed. */
  links: () => Map<string, Relationship>;
}

/** What a `<c>` element says, gathered until it closes. */
interface OpenCell {
  column: number;
  type: string;
  style: number;
  value: string | null;
  inline: string | null;
  formula: boolean;
}

function cellText(cell: OpenCell, context: SheetContext): string {
  switch (cell.type) {
    case "s": {
      const index = Number.parseInt(cell.value ?? "", 10);
      return context.strings[index] ?? "";
    }
    case "inlineStr":
      return unescapeText(cell.inline ?? cell.value ?? "");
    case "str":
      return unescapeText(cell.value ?? "");
    case "e":
      return cell.value ?? "";
    case "b":
      if (cell.value === null || cell.value === "") return "";
      return cell.value === "0" || cell.value === "false" ? "false" : "true";
    case "d": {
      // ISO 8601 text (strict files); without a zone it is meant as written.
      const text = cell.value ?? "";
      const date = new Date(
        /[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`,
      );
      if (Number.isNaN(date.getTime())) return text;
      const iso = date.toISOString();
      return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
    }
    default: {
      if (cell.value === null || cell.value.trim() === "") return "";
      const number = Number.parseFloat(cell.value);
      if (Number.isNaN(number)) return "";
      return context.dateStyles[cell.style]
        ? dateText(number, context.date1904)
        : String(number);
    }
  }
}

function readSheet(xml: string, context: SheetContext): string[][] {
  const matrix: string[][] = [];
  let cells = 0;
  let inData = false;
  let rowNumber = 0;
  let row: string[] | null = null;
  let cell: OpenCell | null = null;
  let column = 0;
  /** Which element's text is being gathered: "v", inline "t", or none. */
  let gathering: "v" | "t" | null = null;
  let phonetic = 0;
  const links: Array<{ reference: string; id: string | undefined }> = [];

  const spend = (count: number): void => {
    cells += count;
    if (cells > XLSX_MAX_CELLS)
      throw new XlsxLimitError("The sheet has too many cells");
  };

  const openRow = (attributes: XmlAttributes): void => {
    const given = Number.parseInt(attributes.r ?? "", 10);
    rowNumber = Number.isInteger(given) && given > 0 ? given : rowNumber + 1;
    if (rowNumber > XLSX_MAX_ROWS)
      throw new XlsxLimitError("A row lies beyond the last row");
    // Rows left out of the file stay in the table as empty rows.
    spend(Math.max(0, rowNumber - matrix.length));
    row = matrix[rowNumber - 1] ?? [];
    column = 0;
  };

  const closeCell = (): void => {
    if (!cell || !row) return;
    const text = cellText(cell, context);
    // A cell without content only carries a style; it does not widen the row.
    if (
      text !== "" ||
      cell.value !== null ||
      cell.inline !== null ||
      cell.formula
    ) {
      if (cell.column > row.length) {
        spend(cell.column - row.length);
        while (row.length < cell.column - 1) row.push("");
      }
      row[cell.column - 1] = text;
    }
    cell = null;
  };

  parseXml(xml, {
    open: (name, attributes) => {
      if (name === "sheetData") inData = true;
      else if (name === "hyperlink" && !inData) {
        if (attributes.ref !== undefined)
          links.push({
            reference: attributes.ref,
            id: attribute(attributes, "id"),
          });
      } else if (!inData) return;
      else if (name === "row") openRow(attributes);
      else if (name === "c" && row) {
        const given = columnOf(attributes.r ?? "");
        column = given > 0 ? given : column + 1;
        if (column > XLSX_MAX_COLUMNS)
          throw new XlsxLimitError("A cell lies beyond the last column");
        const style = Number.parseInt(attributes.s ?? "0", 10);
        cell = {
          column,
          type: attributes.t ?? "n",
          style: Number.isInteger(style) && style >= 0 ? style : 0,
          value: null,
          inline: null,
          formula: false,
        };
      } else if (!cell) return;
      else if (name === "v") {
        gathering = "v";
        cell.value ??= "";
      } else if (name === "f") cell.formula = true;
      else if (name === "is") cell.inline ??= "";
      else if (name === "rPh") phonetic++;
      else if (name === "t" && cell.inline !== null && phonetic === 0)
        gathering = "t";
    },
    close: (name) => {
      if (name === "sheetData") inData = false;
      else if (!inData) return;
      else if (name === "row") {
        if (row) {
          while (matrix.length < rowNumber - 1) matrix.push([]);
          matrix[rowNumber - 1] = row;
        }
        row = null;
        cell = null;
      } else if (name === "c") closeCell();
      else if (name === "v" || name === "t") gathering = null;
      else if (name === "rPh") phonetic = Math.max(0, phonetic - 1);
    },
    text: (text) => {
      if (!cell || gathering === null) return;
      if (gathering === "v") cell.value = (cell.value ?? "") + text;
      else cell.inline = (cell.inline ?? "") + text;
    },
  });

  // A linked cell without a label reads as its address.
  if (links.length > 0) {
    let targets: Map<string, Relationship> | null = null;
    for (const { reference, id } of links) {
      if (id === undefined || reference.includes(":")) continue;
      const linkRow =
        matrix[Number.parseInt(reference.replace(/^\D+/, ""), 10) - 1];
      const index = columnOf(reference) - 1;
      if (!linkRow || index < 0 || index >= linkRow.length) continue;
      if (linkRow[index] !== "") continue;
      targets ??= context.links();
      const target = targets.get(id);
      if (target?.external) linkRow[index] = target.target;
    }
  }
  return matrix;
}

const WORKBOOK_FALLBACK = "xl/workbook.xml";

/**
 * The worksheets of a workbook in the order of its tabs, hidden ones
 * included; chart sheets are left out. Throws when the file is no ZIP
 * archive, holds no workbook or breaks a limit.
 */
export function readXlsxSheets(xlsx: Buffer): XlsxSheet[] {
  const pkg = new Package(xlsx);
  const root = ofType(pkg.relationships(""), "officeDocument");
  const workbookPart =
    root && !root.external && pkg.has(root.target)
      ? root.target
      : WORKBOOK_FALLBACK;
  const workbookXml = pkg.text(workbookPart);
  if (workbookXml === null) throw new Error("The file holds no workbook");

  const tabs: Array<{ name: string; id: string | undefined }> = [];
  let date1904 = false;
  parseXml(workbookXml, {
    open: (name, attributes) => {
      if (name === "sheet")
        tabs.push({
          name: attributes.name ?? "",
          id: attribute(attributes, "id"),
        });
      else if (name === "workbookPr") date1904 = isTrue(attributes.date1904);
    },
    close: () => undefined,
    text: () => undefined,
  });

  const relationships = pkg.relationships(workbookPart);
  const dir = posix.dirname(workbookPart);
  const partOf = (kind: string, fallback: string): string =>
    ofType(relationships, kind)?.target ?? posix.join(dir, fallback);

  // Read once, and only when a sheet is read.
  let shared: { strings: string[]; dateStyles: boolean[] } | null = null;
  const sharedParts = (): { strings: string[]; dateStyles: boolean[] } => {
    if (shared) return shared;
    const stringsXml = pkg.text(partOf("sharedStrings", "sharedStrings.xml"));
    const stylesXml = pkg.text(partOf("styles", "styles.xml"));
    shared = {
      strings: stringsXml === null ? [] : readSharedStrings(stringsXml),
      dateStyles: stylesXml === null ? [] : readDateStyles(stylesXml),
    };
    return shared;
  };

  const sheets: XlsxSheet[] = [];
  for (const tab of tabs) {
    const relationship =
      tab.id === undefined ? undefined : relationships.get(tab.id);
    if (!relationship || relationship.external) continue;
    if (!relationship.type.endsWith("/worksheet")) continue;
    const part = relationship.target;
    sheets.push({
      name: tab.name,
      read: () => {
        const xml = pkg.text(part);
        if (xml === null) throw new Error(`The workbook lacks ${part}`);
        return readSheet(xml, {
          ...sharedParts(),
          date1904,
          links: () => pkg.relationships(part),
        });
      },
    });
  }
  return sheets;
}
