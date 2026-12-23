import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { XmlError, attribute, parseXml, xmlText } from "./xml-tokens";

/** The tokens of a document, one line each. */
function tokens(xml: string): string[] {
  const seen: string[] = [];
  parseXml(xml, {
    open: (name, attributes) =>
      seen.push(`<${name}${JSON.stringify(attributes)}`),
    close: (name) => seen.push(`>${name}`),
    text: (text) => seen.push(`"${text}`),
  });
  return seen;
}

describe("the XML tokenizer", () => {
  it("reports elements without their prefix, attributes and text", () => {
    expect(
      tokens(
        `\uFEFF<?xml version="1.0"?><x:a xmlns:x="urn:x" r:id='R1' n = "1"><b/>t &amp; <![CDATA[<raw>&amp;]]><!-- no --></x:a >`,
      ),
    ).toEqual([
      `<a{"xmlns:x":"urn:x","r:id":"R1","n":"1"}`,
      `<b{}`,
      `>b`,
      `"t & `,
      `"<raw>&amp;`,
      `>a`,
    ]);
  });

  it("decodes the predefined entities and character references", () => {
    expect(
      tokens(`<a b="&lt;&quot;&#65;&#x1F600;">&gt;&apos;&#13;</a>`),
    ).toEqual([`<a{"b":"<\\"A😀"}`, `">'\r`, `>a`]);
  });

  it("reads a line end the way XML does, however it is written", () => {
    expect(tokens("<a>1\r\n2\r3\n4</a>")[1]).toBe(`"1\n2\n3\n4`);
  });

  it("finds the end of a tag behind a quoted '>'", () => {
    expect(tokens(`<a b="x>y" c='/>'/>`)).toEqual([
      `<a{"b":"x>y","c":"/>"}`,
      `>a`,
    ]);
  });

  it("looks an attribute up with or without its prefix", () => {
    expect(attribute({ "r:id": "R1", name: "n" }, "id")).toBe("R1");
    expect(attribute({ "r:id": "R1", name: "n" }, "name")).toBe("n");
    expect(attribute({ name: "n" }, "id")).toBeUndefined();
  });

  it("refuses a document type declaration, and with it every own entity", () => {
    const bomb = `<!DOCTYPE a [<!ENTITY x "xxxxxxxxxx"><!ENTITY y "&x;&x;&x;&x;">]><a>&y;</a>`;
    expect(() => tokens(bomb)).toThrow(XmlError);
    expect(() => tokens(`<a>&y;</a>`)).toThrow("Unknown entity");
    expect(() =>
      tokens(`<!DOCTYPE a SYSTEM "file:///etc/passwd"><a/>`),
    ).toThrow(XmlError);
  });

  it.each([
    `<a`,
    `<a b=1>`,
    `<a b="1>`,
    `<a b>`,
    `<a></a`,
    `<!-- open`,
    `<![CDATA[ open`,
    `<?pi open`,
    `<a>&#xD800;</a>`,
    `<a>&#99999999;</a>`,
    `<a>&amp</a>`,
    `<>`,
  ])("refuses the malformed %s", (xml) => {
    expect(() => tokens(xml)).toThrow(XmlError);
  });

  it("reads UTF-16 when a byte order mark says so", () => {
    const le = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from("<a>é</a>", "utf16le"),
    ]);
    expect(xmlText(le)).toBe("<a>é</a>");
    const be = Buffer.from(le);
    be.swap16();
    expect(xmlText(be)).toBe("<a>é</a>");
    expect(xmlText(Buffer.from("<a>é</a>"))).toBe("<a>é</a>");
  });

  it("takes time in proportion to the input, whatever it holds", () => {
    const size = 2_000_000;
    const hostile = [
      "<".repeat(size),
      `<a ${"b ".repeat(size / 2)}`,
      `<a>${"&".repeat(size)}</a>`,
      `<a b="${"'".repeat(size)}`,
      `<a>${"&#".repeat(size / 2)}</a>`,
      `${"<a>".repeat(size / 3)}`,
      `<a ${'b="" '.repeat(size / 5)}/>`,
    ];
    const started = performance.now();
    for (const xml of hostile) {
      try {
        tokens(xml);
      } catch (error) {
        expect(error).toBeInstanceOf(XmlError);
      }
    }
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it("answers any text with tokens or an XmlError", () => {
    const piece = fc.constantFrom(
      "<",
      ">",
      "/",
      "?",
      "!",
      "-",
      "[",
      "]",
      "&",
      ";",
      "#",
      "x",
      '"',
      "'",
      "=",
      " ",
      "\r",
      "a",
      "b:",
      "CDATA",
      "DOCTYPE",
      "&amp;",
      "<a>",
      "</a>",
      "é",
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }), (pieces) => {
        try {
          tokens(pieces.join(""));
        } catch (error) {
          expect(error).toBeInstanceOf(XmlError);
        }
      }),
      { numRuns: 3000, seed: 20261223 },
    );
  });
});
