import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { storeHeaderScore, storesFromRows } from "./store-import";
import { readWorkbook } from "./table-text";
import {
  XLSX_MAX_CELLS,
  XLSX_MAX_ROWS,
  XlsxLimitError,
  isDateFormat,
  readXlsxSheets,
} from "./xlsx-read";
import recorded from "./xlsx-read.recorded.json";
import {
  MAIN,
  PKG,
  RECORDED,
  REL,
  openXmlSdkWorkbook,
  workbook,
} from "./xlsx.test-setup";
import { XmlError } from "./xml-tokens";
import {
  ZIP_MAX_ENTRIES,
  ZIP_MAX_ENTRY_BYTES,
  ZIP_MAX_TOTAL_BYTES,
  ZipLimitError,
  writeZip,
} from "./zip";

vi.mock("electron", () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd() },
}));

type Sheets = Array<{ name: string; matrix: string[][] }>;

const read = (xlsx: Buffer): Sheets =>
  readXlsxSheets(xlsx).map((sheet) => ({
    name: sheet.name,
    matrix: sheet.read(),
  }));

/** The one sheet of a workbook made of these rows. */
const rowsOf = (
  rows: string,
  more: Partial<Parameters<typeof workbook>[0]> = {},
): string[][] =>
  read(workbook({ ...more, sheets: [{ name: "S", rows }] }))[0].matrix;

/**
 * Where this reader means to differ from what exceljs 4.4.0 gave for the
 * recorded workbooks: [workbook, sheet, row, column] → the text now.
 */
const DIFFERS: Array<[string, number, number, number, string]> = [
  // The text result of a formula in a date-formatted cell stays text;
  // exceljs made the date 1899-12-31 of the text "1".
  ["dates", 0, 2, 7, "1"],
];

describe("the XLSX reader against the record of exceljs", () => {
  it.each(Object.keys(RECORDED))("reads %s as exceljs did", (name) => {
    const expected = structuredClone(
      (recorded as unknown as Record<string, Sheets>)[name],
    );
    for (const [book, sheet, row, column, text] of DIFFERS)
      if (book === name) expected[sheet].matrix[row][column] = text;
    expect(read(RECORDED[name]())).toEqual(expected);
  });

  it("has a record for every workbook, and no other", () => {
    expect(Object.keys(recorded).sort()).toEqual(Object.keys(RECORDED).sort());
  });
});

describe("cell texts", () => {
  it("reads strings, numbers, booleans, errors and formula results", () => {
    const [types] = read(RECORDED["cell types"]());
    expect(types.matrix[0].slice(0, 4)).toEqual([
      "plain",
      "rich text end",
      "東京",
      "  spaced  ",
    ]);
    expect(types.matrix[3]).toEqual(["true", "false", "#N/A", "#DIV/0!"]);
    expect(types.matrix[4]).toEqual(["2", "ab", "true", "#DIV/0!", "", "84"]);
  });

  it("writes a date as its day and a time of day with it", () => {
    const [dates] = read(RECORDED.dates());
    expect(dates.matrix[0].slice(0, 4)).toEqual([
      "2024-01-05",
      "2024-01-05T12:00:00.000Z",
      "1899-12-30T18:00:00.000Z",
      "2024-01-05",
    ]);
    // A number with a unit, a currency or a colour is no date.
    expect(dates.matrix[0][4]).toBe("12.5");
    expect(dates.matrix[1].slice(2)).toEqual([
      "99.9",
      "2024-01-05T02:57:46.598Z",
      "3.14",
      "5",
      "2.5",
      "0.25",
    ]);
    expect(read(RECORDED["1904 dates"]())[0].matrix).toEqual([
      ["2024-01-05", "1904-01-01", "43834"],
    ]);
  });

  it("tells date formats from number formats", () => {
    for (const code of [
      "yyyy-mm-dd",
      "DD.MM.YYYY",
      "d/m/yy h:mm",
      "[$-409]mmm\\ d\\,\\ yyyy",
      "[h]:mm:ss",
      "mm:ss.0",
      "h:mm AM/PM",
      '[$-F800]dddd", "mmmm dd", "yyyy',
    ])
      expect(isDateFormat(code), code).toBe(true);
    for (const code of [
      "General",
      "0.00",
      "#,##0.00",
      "0%",
      "0.00E+00",
      "@",
      '0.0" days"',
      '#,##0.00\\ "€"',
      "_-* #,##0.00\\ _€_-",
      "[Red]0.0;[Blue]-0.0",
      "0\\ \\d",
      "# ?/?",
      "[$USD] #,##0",
      '"dmy"0',
    ])
      expect(isDateFormat(code), code).toBe(false);
  });

  it("uses the format of the default style for cells that name none", () => {
    // Style 0 is a date format here: every plain number is a date.
    expect(
      rowsOf(`<row r="1"><c r="A1"><v>45296</v></c></row>`, { styles: [14] }),
    ).toEqual([["2024-01-05"]]);
  });

  it("reads a date written as ISO 8601 text", () => {
    expect(
      rowsOf(
        `<row r="1"><c r="A1" t="d"><v>2024-01-05T00:00:00Z</v></c><c r="B1" t="d"><v>2024-01-05T12:30:00</v></c><c r="C1" t="d"><v>no date</v></c></row>`,
      ),
    ).toEqual([["2024-01-05", "2024-01-05T12:30:00.000Z", "no date"]]);
  });

  it("undoes SpreadsheetML's escapes in every kind of string cell", () => {
    expect(
      rowsOf(
        `<row r="1"><c r="A1" t="str"><v>a_x000A_b</v></c><c r="B1" t="inlineStr"><is><t>_x0041__x005F_x0042_</t></is></c></row>`,
      ),
    ).toEqual([["a\nb", "A_x0042_"]]);
  });

  it("reads junk in a number cell as nothing", () => {
    expect(
      rowsOf(
        `<row r="1"><c r="A1"><v>abc</v></c><c r="B1"><v> </v></c><c r="C1" t="s"><v>99</v></c><c r="D1"><v>1</v></c></row>`,
      ),
    ).toEqual([["", "", "", "1"]]);
  });

  it("gives a linked cell without a label its address", () => {
    expect(read(RECORDED.links())[0].matrix).toEqual([
      ["label", "https://example.org/b", "", "5"],
      ["label", "label"],
    ]);
    const linked = workbook({
      sheets: [
        {
          name: "S",
          rows: `<row r="1"><c r="A1" t="inlineStr"><is><t></t></is></c><c r="B1"><v>1</v></c></row>`,
          after: `<hyperlinks><hyperlink ref="A1" r:id="rIdA"/></hyperlinks>`,
          links: { rIdA: "https://example.org/a?x=1&y=2" },
        },
      ],
    });
    expect(read(linked)[0].matrix).toEqual([
      ["https://example.org/a?x=1&y=2", "1"],
    ]);
  });
});

describe("rows, columns and sheets", () => {
  it("keeps every row at its number and every cell in its column", () => {
    expect(read(RECORDED["rows and columns with gaps"]())[0].matrix).toEqual([
      ["x", "", "3", "", "", "6"],
      [],
      ["", "2"],
      [],
      [],
      [],
      [...Array.from({ length: 26 }, () => ""), "27"],
      [],
      [],
    ]);
  });

  it("counts on when a row or a cell does not say where it is", () => {
    expect(
      rowsOf(
        `<row><c><v>1</v></c><c><v>2</v></c></row><row r="3"><c r="B3"><v>3</v></c><c><v>4</v></c></row><row><c><v>5</v></c></row>`,
      ),
    ).toEqual([["1", "2"], [], ["", "3", "4"], ["5"]]);
  });

  it("lists the worksheets in the order of the tabs, without chart sheets", () => {
    expect(read(RECORDED["several sheets"]()).map((s) => s.name)).toEqual([
      "First & <foremost>",
      "Second",
      "Last",
    ]);
    const withChart = workbook({
      sheets: [
        { name: "Chart", rows: "", kind: "chartsheet" },
        { name: "Data", rows: `<row r="1"><c r="A1"><v>1</v></c></row>` },
      ],
    });
    expect(read(withChart)).toEqual([{ name: "Data", matrix: [["1"]] }]);
  });

  it("opens only the sheets that are read", () => {
    const sheets = readXlsxSheets(
      workbook({
        sheets: [
          {
            name: "Broken",
            rows: `<row r="1"><c r="A1"><v>1</v></c>&bad;</row>`,
          },
          { name: "Fine", rows: `<row r="1"><c r="A1"><v>1</v></c></row>` },
        ],
      }),
    );
    expect(sheets[1].read()).toEqual([["1"]]);
    expect(() => sheets[0].read()).toThrow(XmlError);
  });
});

describe("workbooks other programs write", () => {
  const part = (
    name: string,
    text: string,
  ): { name: string; data: Buffer } => ({
    name,
    data: Buffer.from(text, "utf8"),
  });

  it("imports one with namespace prefixes, absolute targets and a BOM: right sheet, header below a title, real row numbers", async () => {
    const matrix = await readWorkbook(openXmlSdkWorkbook(), storeHeaderScore);
    const result = storesFromRows(matrix);
    expect(result.rows).toMatchObject([
      {
        row: 5,
        name: "Kroger Mason",
        address: "Main St 1, Mason, OH 45040",
        state: "OH",
        postcode: "45040",
        lat: 39.36,
        lon: -84.31,
      },
      { row: 7, name: "Kroger Lebanon" },
    ]);
    expect(result).toMatchObject({ totalRows: 2, issues: [] });
  });

  it("reads the strict variant with its other namespaces", () => {
    const main = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const rel = "http://purl.oclc.org/ooxml/officeDocument/relationships";
    const strict = writeZip([
      part(
        "_rels/.rels",
        `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
      part(
        "xl/workbook.xml",
        `<workbook xmlns="${main}" xmlns:r="${rel}" conformance="strict"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      part(
        "xl/_rels/workbook.xml.rels",
        `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      part(
        "xl/worksheets/sheet1.xml",
        `<worksheet xmlns="${main}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>strict</t></is></c></row></sheetData></worksheet>`,
      ),
    ]);
    expect(read(strict)).toEqual([{ name: "S", matrix: [["strict"]] }]);
  });

  it("finds a workbook under another name, parts in any case, and does without styles and strings", () => {
    const odd = writeZip([
      part(
        "_rels/.rels",
        `<Relationships xmlns="${PKG}"><Relationship Id="a" Type="${REL}/officeDocument" Target="/book/Main.xml"/></Relationships>`,
      ),
      part(
        "book/main.xml",
        `<workbook xmlns="${MAIN}" xmlns:rel="${REL}"><sheets><sheet name="S" sheetId="1" rel:id="s1"/></sheets></workbook>`,
      ),
      part(
        "book/_rels/main.xml.rels",
        `<Relationships xmlns="${PKG}"><Relationship Id="s1" Type="${REL}/worksheet" Target="../Sheets/One.xml"/></Relationships>`,
      ),
      part(
        "sheets/one.xml",
        `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="a1"><v>1</v></c><c r="b1" t="s"><v>0</v></c><c r="c1" s="3"><v>2</v></c></row></sheetData></worksheet>`,
      ),
    ]);
    expect(read(odd)).toEqual([{ name: "S", matrix: [["1", "", "2"]] }]);
  });

  it("does not follow a sheet that lies outside the file", () => {
    const outside = writeZip([
      part(
        "xl/workbook.xml",
        `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/><sheet name="T" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      ),
      part(
        "xl/_rels/workbook.xml.rels",
        `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="file:///etc/passwd" TargetMode="External"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="../../../etc/passwd"/></Relationships>`,
      ),
    ]);
    const sheets = readXlsxSheets(outside);
    expect(sheets.map((s) => s.name)).toEqual(["T"]);
    expect(() => sheets[0].read()).toThrow("lacks");
  });
});

describe("files that are no workbook or ask for too much", () => {
  it("refuses what is no ZIP archive or holds no workbook", () => {
    expect(() => readXlsxSheets(Buffer.from("not a zip"))).toThrow(
      "Not a ZIP archive",
    );
    expect(() =>
      readXlsxSheets(writeZip([{ name: "a.txt", data: Buffer.from("a") }])),
    ).toThrow("no workbook");
  });

  it("refuses a document type declaration in any part", () => {
    const rows = `<row r="1"><c r="A1"><v>1</v></c></row>`;
    const entries = workbook({ sheets: [{ name: "S", rows }] });
    expect(read(entries)).toHaveLength(1);
    const bomb = writeZip([
      {
        name: "xl/workbook.xml",
        data: Buffer.from(
          `<!DOCTYPE w [<!ENTITY a "aaaaaaaaaa">]><workbook xmlns="${MAIN}"/>`,
        ),
      },
    ]);
    expect(() => readXlsxSheets(bomb)).toThrow(XmlError);
  });

  it("refuses rows and columns beyond the grid", () => {
    expect(() => rowsOf(`<row r="${XLSX_MAX_ROWS + 1}"/>`)).toThrow(
      XlsxLimitError,
    );
    expect(() => rowsOf(`<row r="1"><c r="XFE1"><v>1</v></c></row>`)).toThrow(
      XlsxLimitError,
    );
    expect(() =>
      rowsOf(`<row r="1"><c r="ZZZZZZZZZZZZZZZZZZZZ1"><v>1</v></c></row>`),
    ).toThrow(XlsxLimitError);
    expect(rowsOf(`<row r="1"><c r="XFD1"><v>1</v></c></row>`)[0]).toHaveLength(
      16384,
    );
  });

  it("refuses a small file that spreads over too many cells", () => {
    // One cell in the last column makes a row 16,384 wide.
    const wide = Array.from(
      { length: Math.ceil(XLSX_MAX_CELLS / 16384) + 1 },
      (_, i) => `<row r="${i + 1}"><c r="XFD${i + 1}"><v>1</v></c></row>`,
    ).join("");
    const xlsx = workbook({ sheets: [{ name: "S", rows: wide }] });
    expect(xlsx.length).toBeLessThan(64 * 1024);
    expect(() => read(xlsx)).toThrow(XlsxLimitError);
  });

  it("refuses more parts than a workbook has", () => {
    const parts = Array.from({ length: ZIP_MAX_ENTRIES + 1 }, (_, i) => ({
      name: `p${i}.bin`,
      data: Buffer.alloc(0),
    }));
    expect(() => readXlsxSheets(writeZip(parts))).toThrow(ZipLimitError);
  });

  it("refuses sheets that add up to more than the total limit", () => {
    // Spaces deflate to almost nothing: a small file, a huge workbook.
    const count = Math.ceil(ZIP_MAX_TOTAL_BYTES / ZIP_MAX_ENTRY_BYTES) + 1;
    const filler = " ".repeat(ZIP_MAX_ENTRY_BYTES - 1024);
    const xlsx = workbook({
      sheets: Array.from({ length: count }, (_, i) => ({
        name: `S${i}`,
        rows: filler,
      })),
    });
    expect(xlsx.length).toBeLessThan(1024 * 1024);
    const sheets = readXlsxSheets(xlsx);
    expect(() => sheets.forEach((sheet) => sheet.read())).toThrow(
      ZipLimitError,
    );
  });

  it("answers arbitrary bytes and arbitrary sheet contents with rows or an Error", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 1024 }), (bytes) => {
        expect(() => readXlsxSheets(Buffer.from(bytes))).toThrow(Error);
      }),
      { numRuns: 300, seed: 20261223 },
    );
    const piece = fc.constantFrom(
      "<row>",
      "</row>",
      `<row r="3">`,
      `<c r="B2">`,
      "<c>",
      "</c>",
      "<v>",
      "</v>",
      "<is>",
      "</is>",
      "<t>",
      "</t>",
      "<f>",
      "</f>",
      "<rPh>",
      "</rPh>",
      `<c t="s">`,
      `<c t="b" s="1">`,
      `<c t="d">`,
      "1",
      "x",
      "&amp;",
      "</sheetData>",
      "<sheetData>",
      `<hyperlink ref="A1" r:id="rIdA"/>`,
      "<",
      "&",
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 30 }), (pieces) => {
        try {
          const matrix = rowsOf(pieces.join(""), { styles: [0, 14] });
          for (const row of matrix)
            for (const cell of row) expect(typeof cell).toBe("string");
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
        }
      }),
      { numRuns: 2000, seed: 20261223 },
    );
  });
});
