import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SOURCE_CLASSES, type SourceClass } from "../image-series";
import type { Store } from "../types";
import { bootstrapInterval } from "./bootstrap";
import { dayAdjusted } from "./day-effects";
import { fillMeasure, sameStoreChanges, type FillImage } from "./fill";
import { changeWeights } from "./regions";
import { sceneAdjusted } from "./scene-peers";

/**
 * The constructed images of research/measurement/tests/reference_vector.json,
 * with what research/measurement/fill.py makes of them.
 */

type Row = [
  store: string,
  ticker: string,
  captured: string,
  source: SourceClass,
  count: number,
  capacity: number,
  lat: number,
  lon: number,
  state: string,
];
interface Quarter {
  ticker: string;
  end: string;
  pairs: number;
  delta: number | null;
  se: number | null;
  low: number | null;
  high: number | null;
  equal: number | null;
  region: number | null;
}
type Measure = "fill" | "day" | "scene";

const vector = JSON.parse(
  readFileSync(
    resolve(
      __dirname,
      "../../../../research/measurement/tests/reference_vector.json",
    ),
    "utf8",
  ),
) as {
  min_pairs: Record<Measure, number>;
  ends: string[];
  images: Row[];
  expected: Record<
    Measure,
    { values: Array<number | null>; quarters: Quarter[] }
  >;
};

const images = vector.images.map(
  ([store, firm, captured, sourceClass, count, capacity, lat, lon, state]) => ({
    store,
    firm,
    captured,
    sourceClass,
    count,
    capacity,
    lat,
    lon,
    state,
    scene: `${captured}|${sourceClass}`,
    fill: count / capacity,
  }),
);

const VALUES: Record<Measure, () => Array<number | null>> = {
  fill: () => images.map((i) => i.fill),
  day: () => dayAdjusted(images),
  scene: () => sceneAdjusted(images).map((a) => a?.value ?? null),
};

const near = (got: number | null | undefined, wanted: number | null): void => {
  if (wanted == null) expect(got ?? null).toBeNull();
  else expect(got).toBeCloseTo(wanted, 7);
};
const percent = (share: number | null): number | null =>
  share == null ? null : 100 * share;

describe.each(["fill", "day", "scene"] as const)(
  "reference vector B, %s",
  (measure) => {
    const { values: wanted, quarters } = vector.expected[measure];
    const values = VALUES[measure]();

    it("gives every image the same value, or none", () => {
      expect(images.every((i) => SOURCE_CLASSES.includes(i.sourceClass))).toBe(
        true,
      );
      expect(values).toHaveLength(wanted.length);
      values.forEach((value, i) => near(value, wanted[i]));
    });

    it("gives the same changes, intervals and weights", () => {
      expect(quarters.some((q) => q.delta != null)).toBe(true);
      for (const quarter of quarters) {
        const own = images.flatMap((image, i): FillImage[] =>
          image.firm === quarter.ticker && values[i] != null
            ? [{ ...image, outline: "o", value: values[i] }]
            : [],
        );
        const rows =
          sameStoreChanges(own, vector.ends).get(
            vector.ends.indexOf(quarter.end),
          ) ?? [];
        const needed = vector.min_pairs[measure];
        const change = fillMeasure(rows, needed);
        expect(change.n).toBe(quarter.pairs);
        near(change.value, percent(quarter.delta));
        near(change.se, percent(quarter.se));
        const interval = bootstrapInterval(rows, needed);
        near(interval?.low, percent(quarter.low));
        near(interval?.high, percent(quarter.high));
        const stores = [
          ...new Map(
            images
              .filter((i) => i.firm === quarter.ticker)
              .map((i) => [i.store, { id: i.store, state: i.state }]),
          ).values(),
        ] as Store[];
        const weights = changeWeights(rows, stores, needed);
        near(weights.equal, percent(quarter.equal));
        near(weights.region, percent(quarter.region));
      }
    });
  },
);
