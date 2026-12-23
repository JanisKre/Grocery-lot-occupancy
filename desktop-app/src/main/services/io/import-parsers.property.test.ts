import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { parseStoreCsv } from "./store-import";
import { readZipEntries, writeZip } from "./zip";

vi.mock("electron", () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd() },
}));

/**
 * Property-based (fuzz-style) tests for the import parsers. They feed
 * generated, often malformed input to the code that reads user-supplied
 * files and check that it either returns a result or throws a plain Error,
 * and that the round trips hold. The seed is fixed so runs are reproducible.
 */

const params = { seed: 20261113, numRuns: 200 };

describe("ZIP reader and writer (property)", () => {
  it("round-trips arbitrary entries", () => {
    const entry = fc.record({
      name: fc.stringMatching(/^[\w./-]{1,40}$/),
      data: fc.uint8Array({ maxLength: 512 }).map((a) => Buffer.from(a)),
    });
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 8 }), (entries) => {
        const read = readZipEntries(writeZip(entries));
        expect(read.map((e) => e.name)).toEqual(entries.map((e) => e.name));
        read.forEach((e, i) =>
          expect(e.read().equals(entries[i].data)).toBe(true),
        );
      }),
      params,
    );
  });

  it("rejects arbitrary bytes with an Error, never a crash", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 2048 }), (bytes) => {
        try {
          for (const e of readZipEntries(Buffer.from(bytes))) e.read();
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
        }
      }),
      params,
    );
  });
});

describe("CSV import (property)", () => {
  it("returns a report or throws an Error for arbitrary text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 2000 }), (text) => {
        try {
          const result = parseStoreCsv(text);
          expect(Array.isArray(result.rows)).toBe(true);
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
        }
      }),
      params,
    );
  });
});
