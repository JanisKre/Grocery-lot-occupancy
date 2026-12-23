import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ImportRow } from "@shared/types";
import { isRepeat, RepeatIndex } from "./repeat-index";

const row = (n: number, part: Partial<ImportRow>): ImportRow =>
  ({
    row: n,
    name: "Kroger",
    chain: "Kroger",
    lat: null,
    lon: null,
    ...part,
  }) as ImportRow;

/** What the import did before: each row against all rows kept so far. */
function plain(rows: ImportRow[]): (number | null)[] {
  const kept: ImportRow[] = [];
  return rows.map((next) => {
    const same = kept.find((other) => isRepeat(next, other));
    if (!same) kept.push(next);
    return same?.row ?? null;
  });
}

function indexed(rows: ImportRow[]): (number | null)[] {
  const index = new RepeatIndex();
  return rows.map((next) => {
    const same = index.find(next);
    if (!same) index.add(next);
    return same?.row ?? null;
  });
}

// Few places, addresses and ids, so that rows meet: close together, far
// apart, across the date line and near the pole.
const position = fc.constantFrom(
  [39.1, -84.5],
  [39.1004, -84.5004],
  [39.13, -84.5],
  [39.2, -84.5],
  [51.9, 179.9999],
  [51.9, -179.9999],
  [51.9, 179.93],
  [74.999, -150],
  [75.001, -150],
  [80, 10],
  [80.0005, 10.001],
);
const address = fc.constantFrom(
  undefined,
  "",
  "1 Main St, Cincinnati, OH 45202",
  "1 main st., cincinnati, oh 45202",
  "2 Vine St, Cincinnati, OH 45202",
  "---",
);
const anyRow = fc.record({
  place: fc.option(position, { nil: null }),
  address,
  osm: fc.constantFrom(undefined, undefined, "node/1", "node/2"),
});

describe("repeated rows of an import", () => {
  it("are found as by comparing each row with all before it", () => {
    fc.assert(
      fc.property(fc.array(anyRow, { maxLength: 40 }), (parts) => {
        const rows = parts.map(({ place, address: at, osm }, i) =>
          row(i + 2, {
            address: at,
            osm,
            lat: place?.[0] ?? null,
            lon: place?.[1] ?? null,
          }),
        );
        expect(indexed(rows)).toEqual(plain(rows));
      }),
      { numRuns: 2000, seed: 20261223 },
    );
  });

  it("keeps up with a hundred thousand rows of one name", () => {
    const index = new RepeatIndex();
    const started = performance.now();
    for (let i = 0; i < 100_000; i++) {
      const next = row(i, {
        lat: 25 + (i % 500) * 0.04,
        lon: -120 + Math.floor(i / 500) * 0.2,
        address: `${i} Main St, Springfield, IL 62701`,
      });
      if (!index.find(next)) index.add(next);
    }
    expect(performance.now() - started).toBeLessThan(10_000);
  });
});
