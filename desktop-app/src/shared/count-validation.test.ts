import { describe, expect, it } from "vitest";
import {
  COUNT_RANGE_COVERAGE,
  VALIDATION_THRESHOLDS,
  countRange,
  countWithin,
  validationBy,
  validationCsv,
  validationSamples,
  validationStats,
  type ValidationSample,
} from "./count-validation";
import { SOURCE_CLASSES, type SceneReview } from "./image-series";
import { archived, counted } from "./image-series.test-support";

const hand = (handCount: number): SceneReview => ({
  handCount,
  reviewedAt: "2026-12-08T10:00:00Z",
});

describe("validation samples", () => {
  it("takes hand-counted images with the detector's own count and class", () => {
    const satellite = archived("2020-05-02");
    const samples = validationSamples("a", [
      counted(archived("2019-06-17", "USDA FSA"), [12, 10, 8], {
        review: hand(11),
      }),
      counted(satellite, [7, 5, 4], { review: hand(9) }),
      // Not a sample: no hand count, excluded, stale, unknown source.
      counted(satellite, [7, 5, 4]),
      counted(satellite, [7, 5, 4], {
        review: { ...hand(9), excluded: "obstructed" },
      }),
      counted(satellite, [7, 5, 4], { review: hand(9), stale: true }),
      counted(archived("2020-05-02", ""), [7, 5, 4], { review: hand(9) }),
    ]);
    expect(samples.map((s) => [s.source, s.detector, s.truth])).toEqual([
      ["orthophoto", 10, 11],
      ["satellite", 5, 9],
    ]);
    expect(samples[0].band).toEqual({ low: 8, high: 12 });
  });

  it("writes them as a table with the count at every swept threshold", () => {
    const samples = validationSamples("a", [
      counted(archived("2020-05-02"), [7, 5, 4], { review: hand(9) }),
    ]);
    const csv = validationCsv(
      samples,
      new Map([["a", { osm: "way/1", ticker: "KR", state: "OH" }]]),
    );
    const [header, row, end] = csv
      .split("\n")
      .map((line) => line.split(",") as string[]);
    expect(end).toEqual([""]);
    const cell = (name: string): string => row[header.indexOf(name)];
    expect(row).toHaveLength(12 + VALIDATION_THRESHOLDS.length);
    expect(
      ["osm", "captured_at", "source", "capacity", "hand_count"].map(cell),
    ).toEqual(["way/1", "2020-05-02", "satellite", "100.0", "9"]);
    expect(cell("pilot_only")).toBe("yes");
    expect(["count_0.20", "count_0.30", "count_0.40"].map(cell)).toEqual([
      "7",
      "5",
      "4",
    ]);
    // Not swept, so no count is made up.
    expect(cell("count_0.55")).toBe("");
  });
});

describe("validation statistics", () => {
  const sample = (
    storeId: string,
    detector: number,
    truth: number,
  ): ValidationSample => ({
    storeId,
    key: `${storeId}|k`,
    source: "satellite",
    resolutionM: 0.3,
    detector,
    truth,
    band: { low: detector - 2, high: detector + 2 },
    capturedAt: "2020-05-02",
    capacity: 100,
    model: "lot_vehicles 1",
    threshold: 0.3,
    counts: [],
    pilotOnly: true,
  });

  it("measures bias, error and the band, and waits for 12 stores", () => {
    const stats = validationStats([sample("a", 9, 10), sample("b", 30, 20)])!;
    expect(stats.bias).toBeCloseTo(9 / 30);
    expect(stats.meanAbsError).toBe(5.5);
    expect(stats.within).toBe(0.5);
    expect(stats.bandHolds).toBe(0.5);
    expect(stats.verdict).toBe("fewStores");
    expect(validationStats([])).toBeNull();
  });

  it("passes a class within 10 % bias and 80 % of images within 20 %", () => {
    const good = Array.from({ length: 12 }, (_, i) =>
      sample(`s${i}`, i % 2 === 0 ? 21 : 19, 20),
    );
    expect(validationStats(good)!.verdict).toBe("passes");
    const low = Array.from({ length: 12 }, (_, i) => sample(`s${i}`, 17, 20));
    // 15 % below: within 20 % everywhere, but biased.
    expect(validationStats(low)!.verdict).toBe("fails");
  });

  it("groups by a key in a fixed order", () => {
    const groups = validationBy(
      [sample("a", 9, 10), { ...sample("b", 5, 5), source: "orthophoto" }],
      SOURCE_CLASSES,
      (s) => s.source,
    );
    expect(groups.map((g) => [g.key, g.stats.images])).toEqual([
      ["orthophoto", 1],
      ["satellite", 1],
    ]);
  });
});

describe("range of one count", () => {
  const sample = (
    storeId: string,
    detector: number,
    truth: number,
  ): ValidationSample => ({
    storeId,
    key: `${storeId}-${detector}-${truth}`,
    source: "orthophoto",
    resolutionM: 0.3,
    detector,
    truth,
    band: null,
    capturedAt: "2020-05-02",
    capacity: 100,
    model: "m@1",
    threshold: 0.55,
    counts: [],
    pilotOnly: false,
  });
  /** 19 images of 19 stores: errors of 0 %, 1 %, ... 18 % of the count. */
  const spread = Array.from({ length: 19 }, (_, i) =>
    sample(`s${i}`, 100, 100 + i),
  );

  it("is the error that the covered share of hand counts stays within", () => {
    expect(COUNT_RANGE_COVERAGE).toBe(0.9);
    // Rank ceil(20 * 0.9) = 18 of 19 sorted errors: 17 %.
    expect(countRange(spread)).toEqual({
      relative: 0.17,
      images: 19,
      stores: 19,
    });
  });

  it("gives no range with too few stores or images", () => {
    expect(countRange([])).toBeNull();
    // 30 images, but of 11 stores.
    expect(
      countRange(
        Array.from({ length: 30 }, (_, i) => sample(`s${i % 11}`, 50, 50)),
      ),
    ).toBeNull();
    expect(countRange(spread.slice(0, 12))?.relative).toBe(0.11);
  });

  it("scores an empty count as one vehicle and never goes below zero", () => {
    const empty = Array.from({ length: 12 }, (_, i) => sample(`s${i}`, 0, 2));
    const range = countRange(empty)!;
    expect(range.relative).toBe(2);
    expect(countWithin(0, range)).toEqual({ low: 0, high: 2 });
    expect(countWithin(40, { ...range, relative: 0.17 })).toEqual({
      low: 33,
      high: 47,
    });
  });
});
