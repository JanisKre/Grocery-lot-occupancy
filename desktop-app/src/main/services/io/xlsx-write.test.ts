import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readXlsxSheets } from "./xlsx-read";
import { columnName, writeXlsx, type XlsxCell } from "./xlsx-write";
import { parseXml } from "./xml-tokens";
import { readZipEntries } from "./zip";

const read = (xlsx: Buffer): Array<{ name: string; matrix: string[][] }> =>
  readXlsxSheets(xlsx).map((sheet) => ({
    name: sheet.name,
    matrix: sheet.read(),
  }));

const partOf = (xlsx: Buffer, name: string): string =>
  readZipEntries(xlsx)
    .find((entry) => entry.name === name)!
    .read()
    .toString("utf8");

describe("the XLSX writer", () => {
  const book = writeXlsx([
    {
      name: "Données",
      header: true,
      rows: [
        ["Name", "Count", "Open"],
        ["Kroger & Sons <1>", 12, true],
        ["  spaced  ", -1.5e-7, false],
        ["line one\r\nline two", null, undefined, "'=1+1"],
      ],
      widths: [20, 12],
    },
    { name: "Notes", rows: [["first"], ["second"]], widths: [100] },
  ]);

  it("writes tables that read back cell by cell", () => {
    expect(read(book)).toEqual([
      {
        name: "Données",
        matrix: [
          ["Name", "Count", "Open"],
          ["Kroger & Sons <1>", "12", "true"],
          ["  spaced  ", "-1.5e-7", "false"],
          ["line one\r\nline two", "", "", "'=1+1"],
        ],
      },
      { name: "Notes", matrix: [["first"], ["second"]] },
    ]);
  });

  it("types the cells: text by reference, numbers and booleans as such", () => {
    const sheet = partOf(book, "xl/worksheets/sheet1.xml");
    expect(sheet).toContain(`<c r="B2"><v>12</v></c>`);
    expect(sheet).toContain(`<c r="C2" t="b"><v>1</v></c>`);
    expect(sheet).toMatch(/<c r="A2" t="s"><v>\d+<\/v><\/c>/);
    // Never a formula, whatever the text says.
    expect(sheet).not.toContain("<f");
    expect(partOf(book, "xl/sharedStrings.xml")).toContain(
      '<si><t xml:space="preserve">\'=1+1</t></si>',
    );
  });

  it("makes the header bold, keeps it in view and sets the widths", () => {
    const sheet = partOf(book, "xl/worksheets/sheet1.xml");
    expect(sheet).toContain(
      `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>`,
    );
    expect(sheet).toContain(`<c r="A1" s="1" t="s">`);
    expect(sheet).not.toContain(`<c r="A2" s="1"`);
    expect(sheet).toContain(
      `<cols><col min="1" max="1" width="20" customWidth="1"/><col min="2" max="2" width="12" customWidth="1"/></cols>`,
    );
    expect(sheet).toContain(`<dimension ref="A1:D4"/>`);
    const notes = partOf(book, "xl/worksheets/sheet2.xml");
    expect(notes).not.toContain("<pane");
    expect(notes).not.toContain(`s="1"`);
    // Style 1 is the bold font.
    expect(partOf(book, "xl/styles.xml")).toContain(
      `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
    );
  });

  it("writes parts that are well-formed and named by the content types", () => {
    const names = readZipEntries(book).map((entry) => entry.name);
    expect(names).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/sharedStrings.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
    ]);
    const overrides: string[] = [];
    for (const name of names) {
      const stack: string[] = [];
      parseXml(partOf(book, name), {
        open: (element, attributes) => {
          stack.push(element);
          if (element === "Override") overrides.push(attributes.PartName);
        },
        close: (element) => expect(stack.pop()).toBe(element),
        text: () => undefined,
      });
      expect(stack).toEqual([]);
    }
    expect(overrides.map((part) => part.slice(1)).sort()).toEqual(
      names
        .filter((name) => name.startsWith("xl/") && !name.includes("_rels"))
        .sort(),
    );
  });

  it("gives the same bytes for the same tables", () => {
    const sheets = [{ name: "A", header: true, rows: [["x", 1]] }];
    expect(writeXlsx(sheets).equals(writeXlsx(sheets))).toBe(true);
  });

  it("makes tab names a spreadsheet accepts", () => {
    const names = read(
      writeXlsx(
        [
          "Notes/[1]",
          "'quoted'",
          "",
          "x".repeat(40),
          "x".repeat(40),
          "SAME",
          "same",
          "\uD83D\u0001",
          "a\nb",
        ].map((name) => ({ name, rows: [] })),
      ),
    ).map((sheet) => sheet.name);
    expect(names).toEqual([
      "Notes__1_",
      "quoted",
      "Sheet3",
      "x".repeat(31),
      `${"x".repeat(27)} (2)`,
      "SAME",
      "same (2)",
      "Sheet8",
      "a b",
    ]);
    for (const name of names) expect(name.length).toBeLessThanOrEqual(31);
  });

  it("leaves out what XML cannot hold and what is no number", () => {
    const [sheet] = read(
      writeXlsx([
        {
          name: "S",
          rows: [["a\u0000b\u0001c\uFFFE", "\uD83D", "😀", NaN, Infinity, 1]],
        },
      ]),
    );
    expect(sheet.matrix).toEqual([["abc", "", "😀", "", "", "1"]]);
  });

  it("names columns the way spreadsheets do", () => {
    expect([1, 26, 27, 52, 53, 702, 703, 16384].map(columnName)).toEqual([
      "A",
      "Z",
      "AA",
      "AZ",
      "BA",
      "ZZ",
      "AAA",
      "XFD",
    ]);
  });

  it("refuses a workbook without a sheet", () => {
    expect(() => writeXlsx([])).toThrow("needs a sheet");
  });

  it("writes any table so that it reads back as it was", () => {
    const text = fc.oneof(
      fc.string({ maxLength: 12 }),
      fc.string({ unit: "grapheme", maxLength: 6 }),
      fc.constantFrom(
        " lead",
        "trail ",
        "a\nb",
        "a\r\nb",
        "\r",
        "<&>\"'",
        "_x0041_",
        "_x005F_",
        "_x000D_",
        "tab\there",
        "'=1+1",
        "é€東京😀",
        "]]>",
      ),
    );
    const cell: fc.Arbitrary<XlsxCell> = fc.oneof(
      text,
      fc.integer(),
      fc.double({ noNaN: true, noDefaultInfinity: true }),
      fc.boolean(),
      fc.constant(null),
    );
    // What XML cannot hold is left out; everything else must come back.
    const kept = (value: string): string =>
      [...value]
        .filter((ch) => {
          const code = ch.codePointAt(0)!;
          if (code === 9 || code === 10 || code === 13) return true;
          if (code < 32 || (code >= 0xd800 && code <= 0xdfff)) return false;
          return code !== 0xfffe && code !== 0xffff;
        })
        .join("");
    const shown = (value: XlsxCell): string =>
      value == null
        ? ""
        : typeof value === "string"
          ? kept(value)
          : String(value);
    const trimmed = (matrix: string[][]): string[][] => {
      const rows = matrix.map((row) => {
        const cells = [...row];
        while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
        return cells;
      });
      return rows;
    };
    fc.assert(
      fc.property(
        fc.array(fc.array(cell, { maxLength: 6 }), { maxLength: 6 }),
        fc.boolean(),
        (rows, header) => {
          const [sheet] = read(writeXlsx([{ name: "S", rows, header }]));
          expect(trimmed(sheet.matrix)).toEqual(
            trimmed(rows.map((row) => row.map(shown))),
          );
        },
      ),
      { numRuns: 2000, seed: 20261223 },
    );
  });
});
