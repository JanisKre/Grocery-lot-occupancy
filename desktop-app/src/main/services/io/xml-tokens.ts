/**
 * A small XML tokenizer for the parts of an XLSX package. It reads foreign
 * input, so it does less than XML allows: a document type declaration is
 * refused (and with it every entity a file could define, the "billion
 * laughs"), only the five predefined entities and character references
 * are decoded, and nothing is fetched or included. One pass, no recursion,
 * no pattern that can backtrack.
 *
 * Names are reported without their namespace prefix: SpreadsheetML may be
 * written as `<row>` or as `<x:row>`, and the parts read here hold no
 * element of another vocabulary that the reader could mistake for one.
 */

export type XmlAttributes = Record<string, string>;

export interface XmlHandler {
  /** An element starts; a self-closing one ends right after. */
  open(name: string, attributes: XmlAttributes): void;
  close(name: string): void;
  /** Character data, decoded; one text may arrive in several pieces. */
  text(text: string): void;
}

export class XmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XmlError";
  }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** The longest reference there is: `&#x10FFFF;`. */
const REFERENCE_MAX_CHARS = 10;

/** Text or an attribute value with its references resolved. */
function decode(raw: string): string {
  let at = raw.indexOf("&");
  if (at < 0) return raw;
  let out = "";
  let from = 0;
  while (at >= 0) {
    const end = raw.indexOf(";", at + 1);
    if (end < 0 || end - at > REFERENCE_MAX_CHARS)
      throw new XmlError("Unfinished character reference");
    const name = raw.slice(at + 1, end);
    let char: string | undefined;
    if (name.startsWith("#")) {
      const hex = name[1] === "x";
      const digits = name.slice(hex ? 2 : 1);
      const valid = hex ? /^[0-9a-fA-F]+$/ : /^[0-9]+$/;
      const code = valid.test(digits)
        ? Number.parseInt(digits, hex ? 16 : 10)
        : -1;
      if (code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff))
        throw new XmlError("Invalid character reference");
      char = String.fromCodePoint(code);
    } else {
      char = ENTITIES[name];
      // Any other entity would have to come from a DTD, and there is none.
      if (char === undefined) throw new XmlError(`Unknown entity &${name};`);
    }
    out += raw.slice(from, at) + char;
    from = end + 1;
    at = raw.indexOf("&", from);
  }
  return out + raw.slice(from);
}

const isSpace = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 13;

/** The name after the namespace prefix, if there is one. */
function localName(name: string): string {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(colon + 1);
}

/**
 * The attributes of a start tag (`xml` from `from` to `to`, behind the
 * element name). Keys keep their prefix; `attribute()` looks one up without.
 */
function readAttributes(xml: string, from: number, to: number): XmlAttributes {
  const attributes: XmlAttributes = {};
  let i = from;
  for (;;) {
    while (i < to && isSpace(xml.charCodeAt(i))) i++;
    if (i >= to) return attributes;
    const nameStart = i;
    while (i < to && xml[i] !== "=" && !isSpace(xml.charCodeAt(i))) i++;
    const name = xml.slice(nameStart, i);
    while (i < to && isSpace(xml.charCodeAt(i))) i++;
    if (xml[i] !== "=" || name === "")
      throw new XmlError("Malformed attribute");
    i++;
    while (i < to && isSpace(xml.charCodeAt(i))) i++;
    const quote = xml[i];
    if (quote !== '"' && quote !== "'")
      throw new XmlError("Attribute value without quotes");
    const end = xml.indexOf(quote, i + 1);
    if (end < 0 || end >= to) throw new XmlError("Unfinished attribute value");
    attributes[name] = decode(xml.slice(i + 1, end));
    i = end + 1;
  }
}

/** The value of an attribute by its name without prefix (`r:id` → "id"). */
export function attribute(
  attributes: XmlAttributes,
  name: string,
): string | undefined {
  const plain = attributes[name];
  if (plain !== undefined) return plain;
  for (const key of Object.keys(attributes))
    if (key.endsWith(`:${name}`)) return attributes[key];
  return undefined;
}

/** Where a start tag ends: the first `>` that is not inside a quoted value. */
function tagEnd(xml: string, from: number): number {
  let quote = "";
  for (let i = from; i < xml.length; i++) {
    const ch = xml[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ">") return i;
  }
  return -1;
}

export function parseXml(source: string, handler: XmlHandler): void {
  // XML reads "\r\n" and a lone "\r" as one line feed; a carriage return
  // that is meant is written as a character reference.
  const xml = source.includes("\r") ? source.replace(/\r\n?/g, "\n") : source;
  const length = xml.length;
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      handler.text(decode(xml.slice(i)));
      return;
    }
    if (lt > i) handler.text(decode(xml.slice(i, lt)));
    const next = xml[lt + 1];
    if (next === "/") {
      const end = xml.indexOf(">", lt + 2);
      if (end < 0) throw new XmlError("Unfinished end tag");
      handler.close(localName(xml.slice(lt + 2, end).trimEnd()));
      i = end + 1;
    } else if (next === "?") {
      const end = xml.indexOf("?>", lt + 2);
      if (end < 0) throw new XmlError("Unfinished processing instruction");
      i = end + 2;
    } else if (next === "!") {
      if (xml.startsWith("<!--", lt)) {
        const end = xml.indexOf("-->", lt + 4);
        if (end < 0) throw new XmlError("Unfinished comment");
        i = end + 3;
      } else if (xml.startsWith("<![CDATA[", lt)) {
        const end = xml.indexOf("]]>", lt + 9);
        if (end < 0) throw new XmlError("Unfinished CDATA section");
        handler.text(xml.slice(lt + 9, end));
        i = end + 3;
      } else {
        throw new XmlError("Document type declarations are not accepted");
      }
    } else {
      const end = tagEnd(xml, lt + 1);
      if (end < 0) throw new XmlError("Unfinished start tag");
      const selfClosing = xml[end - 1] === "/";
      const stop = selfClosing ? end - 1 : end;
      let nameEnd = lt + 1;
      while (nameEnd < stop && !isSpace(xml.charCodeAt(nameEnd))) nameEnd++;
      const name = localName(xml.slice(lt + 1, nameEnd));
      if (name === "") throw new XmlError("Element without a name");
      handler.open(name, readAttributes(xml, nameEnd, stop));
      if (selfClosing) handler.close(name);
      i = end + 1;
    }
  }
}

/** The text of an XML part: UTF-8, or UTF-16 when a byte order mark says so. */
export function xmlText(data: Buffer): string {
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(data);
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff)
    return new TextDecoder("utf-16be").decode(data);
  return data.toString("utf8");
}
