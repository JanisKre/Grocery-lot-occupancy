import { writeZip } from "./zip";

/**
 * Workbooks for the tests of the XLSX reader, written part by part so that
 * every byte is known. `xlsx-read.recorded.json` holds what exceljs 4.4.0
 * (the reader until December 2026) made of the same files.
 */

export const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
export const REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const PKG =
  "http://schemas.openxmlformats.org/package/2006/relationships";
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;

export interface SheetPart {
  name: string;
  /** What stands inside `<sheetData>`. */
  rows: string;
  /** What follows `</sheetData>` (hyperlinks, for one). */
  after?: string;
  /** Link targets by relationship id. */
  links?: Record<string, string>;
  /** "chartsheet" for a tab that is no worksheet. */
  kind?: "worksheet" | "chartsheet";
}

export interface WorkbookParts {
  sheets: SheetPart[];
  /** `<si>` elements of the shared string table. */
  strings?: string[];
  /** Custom number formats: id → format code. */
  formats?: Record<number, string>;
  /** The number format id of each cell style, in order (style 0 first). */
  styles?: number[];
  date1904?: boolean;
  /** The order of the tabs, as indexes into `sheets`; default: as listed. */
  order?: number[];
}

const escapeAttribute = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function workbook(parts: WorkbookParts): Buffer {
  const file = (
    name: string,
    text: string,
  ): { name: string; data: Buffer } => ({
    name,
    data: Buffer.from(text, "utf8"),
  });
  const order = parts.order ?? parts.sheets.map((_, i) => i);
  const files = [
    file(
      "[Content_Types].xml",
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${parts.sheets
        .map(
          (sheet, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${sheet.kind ?? "worksheet"}+xml"/>`,
        )
        .join(
          "",
        )}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    ),
    file(
      "_rels/.rels",
      `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    file(
      "xl/workbook.xml",
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}">${parts.date1904 ? `<workbookPr date1904="1"/>` : ""}<sheets>${order
        .map(
          (i, position) =>
            `<sheet name="${escapeAttribute(parts.sheets[i].name)}" sheetId="${position + 1}" r:id="rId${i + 1}"/>`,
        )
        .join("")}</sheets></workbook>`,
    ),
    file(
      "xl/_rels/workbook.xml.rels",
      `${HEAD}<Relationships xmlns="${PKG}">${parts.sheets
        .map(
          (sheet, i) =>
            `<Relationship Id="rId${i + 1}" Type="${REL}/${sheet.kind ?? "worksheet"}" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join(
          "",
        )}<Relationship Id="rIdStyles" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rIdStrings" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    ),
    file(
      "xl/styles.xml",
      `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="${Object.keys(parts.formats ?? {}).length}">${Object.entries(
        parts.formats ?? {},
      )
        .map(
          ([id, code]) =>
            `<numFmt numFmtId="${id}" formatCode="${escapeAttribute(code)}"/>`,
        )
        .join(
          "",
        )}</numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="14" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${(parts.styles ?? [0]).length}">${(
        parts.styles ?? [0]
      )
        .map(
          (id) =>
            `<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0"${id ? ` applyNumberFormat="1"` : ""}/>`,
        )
        .join("")}</cellXfs></styleSheet>`,
    ),
    file(
      "xl/sharedStrings.xml",
      `${HEAD}<sst xmlns="${MAIN}" count="${(parts.strings ?? []).length}" uniqueCount="${(parts.strings ?? []).length}">${(parts.strings ?? []).join("")}</sst>`,
    ),
  ];
  parts.sheets.forEach((sheet, i) => {
    const tag = sheet.kind === "chartsheet" ? "chartsheet" : "worksheet";
    files.push(
      file(
        `xl/worksheets/sheet${i + 1}.xml`,
        `${HEAD}<${tag} xmlns="${MAIN}" xmlns:r="${REL}"><sheetData>${sheet.rows}</sheetData>${sheet.after ?? ""}</${tag}>`,
      ),
    );
    if (sheet.links)
      files.push(
        file(
          `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
          `${HEAD}<Relationships xmlns="${PKG}">${Object.entries(sheet.links)
            .map(
              ([id, target]) =>
                `<Relationship Id="${id}" Type="${REL}/hyperlink" Target="${escapeAttribute(target)}" TargetMode="External"/>`,
            )
            .join("")}</Relationships>`,
        ),
      );
  });
  return writeZip(files);
}

const BOM = "\uFEFF";

/** A cell with an inline string (no shared strings needed). */
const s = (ref: string, text: string): string =>
  `<x:c r="${ref}" t="inlineStr"><x:is><x:t>${text}</x:t></x:is></x:c>`;
const n = (ref: string, value: number): string =>
  `<x:c r="${ref}"><x:v>${value}</x:v></x:c>`;
const sheet = (rows: string[]): string =>
  `${BOM}<?xml version="1.0" encoding="utf-8"?><x:worksheet xmlns:x="${MAIN}"><x:sheetData>${rows.join("")}</x:sheetData></x:worksheet>`;

/**
 * An XLSX written like the Open XML SDK does it: every element with the
 * `x:` prefix, absolute relationship targets, a BOM, a notes sheet first
 * and a title, a note and a blank line above the column names.
 */
export function openXmlSdkWorkbook(): Buffer {
  const file = (
    name: string,
    text: string,
  ): { name: string; data: Buffer } => ({
    name,
    data: Buffer.from(text, "utf8"),
  });
  return writeZip([
    file(
      "[Content_Types].xml",
      `${BOM}<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml" /><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" /><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml" /><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml" /></Types>`,
    ),
    file(
      "_rels/.rels",
      `${BOM}<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="${PKG}"><Relationship Type="${REL}/officeDocument" Target="/xl/workbook.xml" Id="R1" /></Relationships>`,
    ),
    file(
      "xl/workbook.xml",
      `${BOM}<?xml version="1.0" encoding="utf-8"?><x:workbook xmlns:x="${MAIN}"><x:sheets><x:sheet name="Notes" sheetId="1" r:id="R2" xmlns:r="${REL}" /><x:sheet name="Stores" sheetId="2" r:id="R3" xmlns:r="${REL}" /></x:sheets></x:workbook>`,
    ),
    file(
      "xl/_rels/workbook.xml.rels",
      `${BOM}<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="${PKG}"><Relationship Type="${REL}/worksheet" Target="/xl/worksheets/sheet1.xml" Id="R2" /><Relationship Type="${REL}/worksheet" Target="/xl/worksheets/sheet2.xml" Id="R3" /></Relationships>`,
    ),
    file(
      "xl/worksheets/sheet1.xml",
      sheet([`<x:row r="1">${s("A1", "Metric")}${s("B1", "Value")}</x:row>`]),
    ),
    file(
      "xl/worksheets/sheet2.xml",
      sheet([
        `<x:row r="1">${s("A1", "Sample Dataset")}${s("B1", "Sample Dataset")}</x:row>`,
        `<x:row r="2">${s("A2", "Taken from OpenStreetMap")}</x:row>`,
        `<x:row r="4">${s("A4", "ID")}${s("B4", "Store Name")}${s("C4", "Street")}${s("D4", "ZIP Code")}${s("E4", "City")}${s("F4", "State")}${s("G4", "Latitude")}${s("H4", "Longitude")}${s("I4", "Chain")}</x:row>`,
        `<x:row r="5">${n("A5", 1)}${s("B5", "Kroger Mason")}${s("C5", "Main St 1")}${n("D5", 45040)}${s("E5", "Mason")}${s("F5", "OH")}${n("G5", 39.36)}${n("H5", -84.31)}${s("I5", "Kroger")}</x:row>`,
        `<x:row r="7">${n("A7", 2)}${s("B7", "Kroger Lebanon")}${s("C7", "Broadway 2")}${s("D7", "45036")}${s("E7", "Lebanon")}${s("F7", "OH")}${n("G7", 39.43)}${n("H7", -84.21)}${s("I7", "Kroger")}</x:row>`,
      ]),
    ),
  ]);
}

/** The workbooks whose reading by exceljs is on record. */
export const RECORDED: Record<string, () => Buffer> = {
  "cell types": () =>
    workbook({
      strings: [
        `<si><t>plain</t></si>`,
        `<si><r><rPr><b/></rPr><t>rich </t></r><r><t xml:space="preserve">text </t></r><r><t>end</t></r></si>`,
        `<si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="1"/></si>`,
        `<si><t xml:space="preserve">  spaced  </t></si>`,
        `<si><t>a &amp; b &lt;c&gt; &quot;d&quot; &#233; &#x1F600;</t></si>`,
        `<si><t>line one_x000D_
line two</t></si>`,
        `<si><t/></si>`,
        `<si><t>_x005F_x0041_ stays</t></si>`,
      ],
      styles: [0, 0],
      sheets: [
        {
          name: "Types",
          rows: [
            `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c><c r="G1" t="s"><v>6</v></c><c r="H1" t="s"><v>7</v></c></row>`,
            `<row r="2"><c r="A2" t="inlineStr"><is><t>inline</t></is></c><c r="B2" t="inlineStr"><is><r><t>in</t></r><r><rPr><i/></rPr><t>line rich</t></r></is></c><c r="C2" t="inlineStr"><is><t>a &amp; b</t></is></c><c r="D2" t="str"><v>formula text</v></c></row>`,
            `<row r="3"><c r="A3"><v>42</v></c><c r="B3"><v>-3.5</v></c><c r="C3"><v>1.5E-3</v></c><c r="D3" t="n"><v>0</v></c><c r="E3"><v>12345678901234567890</v></c><c r="F3"><v>0.1</v></c><c r="G3"><v>1E+21</v></c><c r="H3"><v>045040</v></c></row>`,
            `<row r="4"><c r="A4" t="b"><v>1</v></c><c r="B4" t="b"><v>0</v></c><c r="C4" t="e"><v>#N/A</v></c><c r="D4" t="e"><v>#DIV/0!</v></c></row>`,
            `<row r="5"><c r="A5"><f>1+1</f><v>2</v></c><c r="B5" t="str"><f>"a"&amp;"b"</f><v>ab</v></c><c r="C5" t="b"><f>TRUE()</f><v>1</v></c><c r="D5" t="e"><f>1/0</f><v>#DIV/0!</v></c><c r="E5"><f>NOW()</f></c><c r="F5"><f t="shared" ref="F5:F6" si="0">A3*2</f><v>84</v></c></row>`,
            `<row r="6"><c r="A6" s="1"/><c r="B6"/><c r="C6"><v>7</v></c><c r="D6" s="1"/><c r="E6"/><c r="F6"><f t="shared" si="0"/><v>-7</v></c><c r="G6" s="1"/></row>`,
          ].join(""),
        },
      ],
    }),
  dates: () =>
    workbook({
      formats: {
        164: "yyyy-mm-dd",
        165: `0.00" kg"`,
        166: `[$-409]d\\-mmm\\-yy;@`,
        167: `#,##0.00\\ "€"`,
        168: "DD.MM.YYYY",
        169: "[h]:mm:ss",
        170: `_-* #,##0.00\\ _€_-;\\-* #,##0.00\\ _€_-`,
        171: "yyyy-mm-dd hh:mm:ss",
        172: `[Red]0.0`,
        173: `0" days"`,
      },
      styles: [
        0, 14, 22, 20, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 2, 9,
      ],
      sheets: [
        {
          name: "Dates",
          rows: [
            `<row r="1"><c r="A1" s="1"><v>45296</v></c><c r="B1" s="2"><v>45296.5</v></c><c r="C1" s="3"><v>0.75</v></c><c r="D1" s="4"><v>45296</v></c><c r="E1" s="5"><v>12.5</v></c><c r="F1" s="6"><v>45296</v></c><c r="G1" s="7"><v>1234.5</v></c></row>`,
            `<row r="2"><c r="A2" s="8"><v>45296</v></c><c r="B2" s="9"><v>1.5</v></c><c r="C2" s="10"><v>99.9</v></c><c r="D2" s="11"><v>45296.123456</v></c><c r="E2" s="12"><v>3.14</v></c><c r="F2" s="13"><v>5</v></c><c r="G2" s="14"><v>2.5</v></c><c r="H2" s="15"><v>0.25</v></c></row>`,
            `<row r="3"><c r="A3" s="1"><v>1</v></c><c r="B3" s="1"><v>60</v></c><c r="C3" s="1"><v>61</v></c><c r="D3" s="1"><v>-5</v></c><c r="E3" s="1"><v>2958465</v></c><c r="F3" s="1"><v>1E+20</v></c><c r="G3" s="4"><f>TODAY()</f><v>45296</v></c><c r="H3" s="4" t="str"><f>TEXT(1,"0")</f><v>1</v></c></row>`,
            `<row r="4"><c r="A4" s="11"><v>45296.99999999</v></c><c r="B4" s="1"><v>45296.000001</v></c><c r="C4"><v>45296</v></c></row>`,
          ].join(""),
        },
      ],
    }),
  "1904 dates": () =>
    workbook({
      date1904: true,
      styles: [0, 14],
      sheets: [
        {
          name: "Mac",
          rows: `<row r="1"><c r="A1" s="1"><v>43834</v></c><c r="B1" s="1"><v>0</v></c><c r="C1"><v>43834</v></c></row>`,
        },
      ],
    }),
  "rows and columns with gaps": () =>
    workbook({
      strings: [`<si><t>x</t></si>`],
      sheets: [
        {
          name: "Sparse",
          rows: [
            `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>3</v></c><c r="F1"><v>6</v></c></row>`,
            `<row r="3"><c r="B3"><v>2</v></c></row>`,
            `<row r="4"/>`,
            `<row r="7"><c r="AA7"><v>27</v></c></row>`,
            `<row r="9" spans="1:2"></row>`,
          ].join(""),
        },
      ],
    }),
  links: () =>
    workbook({
      strings: [`<si><t>label</t></si>`],
      sheets: [
        {
          name: "Links",
          rows: [
            `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/><c r="C1" s="0"/><c r="D1"><v>5</v></c></row>`,
            `<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="s"><v>0</v></c></row>`,
          ].join(""),
          after: `<hyperlinks><hyperlink ref="A1" r:id="rIdA"/><hyperlink ref="B1" r:id="rIdB"/><hyperlink ref="D1" r:id="rIdA"/><hyperlink ref="A2" location="Links!A1"/><hyperlink ref="B2:C2" r:id="rIdB"/></hyperlinks>`,
          links: {
            rIdA: "https://example.org/a?x=1&y=2",
            rIdB: "https://example.org/b",
          },
        },
      ],
    }),
  "several sheets": () =>
    workbook({
      order: [2, 0, 1],
      sheets: [
        {
          name: "Second",
          rows: `<row r="1"><c r="A1"><v>2</v></c></row>`,
        },
        {
          name: "Last",
          rows: `<row r="2"><c r="B2"><v>3</v></c></row>`,
        },
        {
          name: "First & <foremost>",
          rows: `<row r="1"><c r="A1"><v>1</v></c></row>`,
        },
      ],
    }),
  "written by the Open XML SDK": openXmlSdkWorkbook,
  "an empty workbook": () =>
    workbook({ sheets: [{ name: "Empty", rows: "" }] }),
};
