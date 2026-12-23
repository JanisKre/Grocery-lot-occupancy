import { XLSX_MAX_COLUMNS, XLSX_MAX_ROWS } from "./xlsx-read";
import { writeZip } from "./zip";

/**
 * Writes an XLSX workbook of plain tables: the app's own writer, the
 * counterpart of `xlsx-read.ts`. Text, numbers and booleans as typed cells,
 * an optional bold header row that stays in view, column widths. Nothing
 * else: no formulas, so no text of the app's data can become one here
 * (what a spreadsheet would still take for a formula is the caller's to
 * neutralise, see `cellText` in `table-export.service.ts`).
 *
 * The same input gives the same bytes: no creation time, no random ids.
 */

export type XlsxCell = string | number | boolean | null | undefined;

export interface XlsxSheetInput {
  name: string;
  rows: readonly (readonly XlsxCell[])[];
  /** The first row is the header: bold, and it stays when scrolling. */
  header?: boolean;
  /** Column widths in characters, from column A. */
  widths?: readonly number[];
}

const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** Cell style of the header row (see `STYLES`). */
const BOLD = 1;

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/**
 * The text without what XML does not allow: control characters and halves
 * of a surrogate pair.
 */
function allowed(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13) out += text[i];
    else if (code >= 32 && code < 0xd800) out += text[i];
    else if (code >= 0xd800 && code <= 0xdbff) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        out += text[i] + text[i + 1];
        i++;
      }
    } else if (code >= 0xe000 && code <= 0xfffd) out += text[i];
  }
  return out;
}

/**
 * Text as XML character data. A carriage return and anything that looks
 * like SpreadsheetML's own `_xHHHH_` escape are written in that escape, so
 * the text reads back as it was.
 */
function xmlText(raw: string): string {
  const text = allowed(raw);
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "&") out += "&amp;";
    else if (ch === "<") out += "&lt;";
    else if (ch === ">") out += "&gt;";
    else if (ch === "\r") out += "_x000D_";
    else if (ch === "_" && /^_x[0-9A-Fa-f]{4}_/.test(text.slice(i, i + 7)))
      out += "_x005F_";
    else out += ch;
  }
  return out;
}

const xmlAttribute = (text: string): string =>
  xmlText(text).replace(/"/g, "&quot;");

/** 1 → "A", 27 → "AA". */
export function columnName(column: number): string {
  let name = "";
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/**
 * Names a spreadsheet accepts for a tab: at most 31 characters, none of
 * `[ ] : * ? / \`, no apostrophe at either end, no name twice.
 */
function sheetNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((raw, i) => {
    const base =
      allowed(raw)
        .replace(/[\t\n\r]/g, " ")
        .replace(/[[\]:*?/\\]/g, "_")
        .replace(/^'+|'+$/g, "")
        .trim()
        .slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      const suffix = ` (${n})`;
      name = base.slice(0, 31 - suffix.length) + suffix;
    }
    taken.add(name.toLowerCase());
    return name;
  });
}

/** The shared string table: every distinct text once, cells name its index. */
class Strings {
  private readonly index = new Map<string, number>();
  private uses = 0;

  id(text: string): number {
    this.uses++;
    let id = this.index.get(text);
    if (id === undefined) {
      id = this.index.size;
      this.index.set(text, id);
    }
    return id;
  }

  xml(): string {
    const items = [...this.index.keys()].map(
      (text) => `<si><t xml:space="preserve">${xmlText(text)}</t></si>`,
    );
    return `${HEAD}<sst xmlns="${MAIN}" count="${this.uses}" uniqueCount="${items.length}">${items.join("")}</sst>`;
  }
}

function sheetXml(sheet: XlsxSheetInput, strings: Strings): string {
  if (sheet.rows.length > XLSX_MAX_ROWS)
    throw new Error("Too many rows for a spreadsheet");
  let lastColumn = 1;
  const rows = sheet.rows.map((row, r) => {
    if (row.length > XLSX_MAX_COLUMNS)
      throw new Error("Too many columns for a spreadsheet");
    lastColumn = Math.max(lastColumn, row.length);
    const style = sheet.header && r === 0 ? ` s="${BOLD}"` : "";
    const cells = row.map((value, c) => {
      const at = `r="${columnName(c + 1)}${r + 1}"${style}`;
      if (typeof value === "string")
        return `<c ${at} t="s"><v>${strings.id(value)}</v></c>`;
      if (typeof value === "number")
        return Number.isFinite(value) ? `<c ${at}><v>${value}</v></c>` : "";
      if (typeof value === "boolean")
        return `<c ${at} t="b"><v>${value ? 1 : 0}</v></c>`;
      return "";
    });
    return `<row r="${r + 1}">${cells.join("")}</row>`;
  });
  const frozen =
    sheet.header && sheet.rows.length > 0
      ? `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>`
      : "";
  const widths = (sheet.widths ?? [])
    .slice(0, XLSX_MAX_COLUMNS)
    .map((width, i) =>
      Number.isFinite(width) && width > 0
        ? `<col min="${i + 1}" max="${i + 1}" width="${Math.min(255, width)}" customWidth="1"/>`
        : "",
    )
    .join("");
  const last = `${columnName(lastColumn)}${Math.max(1, sheet.rows.length)}`;
  return `${HEAD}<worksheet xmlns="${MAIN}"><dimension ref="A1${last === "A1" ? "" : `:${last}`}"/><sheetViews><sheetView workbookViewId="0">${frozen}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${widths ? `<cols>${widths}</cols>` : ""}<sheetData>${rows.join("")}</sheetData></worksheet>`;
}

export function writeXlsx(sheets: readonly XlsxSheetInput[]): Buffer {
  if (sheets.length === 0) throw new Error("A workbook needs a sheet");
  const names = sheetNames(sheets.map((sheet) => sheet.name));
  const strings = new Strings();
  const sheetParts = sheets.map((sheet) => sheetXml(sheet, strings));
  const part = (name: string, xml: string): { name: string; data: Buffer } => ({
    name,
    data: Buffer.from(xml, "utf8"),
  });
  return writeZip([
    part(
      "[Content_Types].xml",
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/>${sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TYPE}.worksheet+xml"/>`,
        )
        .join(
          "",
        )}<Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${TYPE}.sharedStrings+xml"/></Types>`,
    ),
    part(
      "_rels/.rels",
      `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    part(
      "xl/workbook.xml",
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${names
        .map(
          (name, i) =>
            `<sheet name="${xmlAttribute(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
        )
        .join("")}</sheets></workbook>`,
    ),
    part(
      "xl/_rels/workbook.xml.rels",
      `${HEAD}<Relationships xmlns="${PKG}">${sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join(
          "",
        )}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    ),
    part("xl/styles.xml", STYLES),
    part("xl/sharedStrings.xml", strings.xml()),
    ...sheetParts.map((xml, i) => part(`xl/worksheets/sheet${i + 1}.xml`, xml)),
  ]);
}
