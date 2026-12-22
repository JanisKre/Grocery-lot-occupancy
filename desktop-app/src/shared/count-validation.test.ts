import { describe, expect, it } from "vitest";
import {
  validationBy,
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
