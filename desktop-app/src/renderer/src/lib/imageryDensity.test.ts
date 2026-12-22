import { describe, expect, it } from "vitest";
import { MIN_PAIRS } from "@shared/analysis/fill";
import { countingTime, DENSEST_CHAIN, expectedPairs } from "./imageryDensity";

describe("expectedPairs", () => {
  it("is enough for all stores of one chain only, and shrinks with fewer", () => {
    expect(expectedPairs(DENSEST_CHAIN, 1)).toBeGreaterThanOrEqual(MIN_PAIRS);
    expect(expectedPairs(DENSEST_CHAIN, 0.02)).toBe(1);
    expect(expectedPairs("COST", 1)).toBeLessThan(MIN_PAIRS);
    expect(expectedPairs("TGT", 1)).toBeNull();
  });
});

describe("countingTime", () => {
  it("spans the two test runs, in minutes for a few stores", () => {
    expect(countingTime(5208)).toEqual({ unit: "hours", from: 65, to: 250 });
    expect(countingTime(60)).toEqual({ unit: "hours", from: 1, to: 3 });
    expect(countingTime(2)).toEqual({ unit: "minutes", from: 2, to: 6 });
  });
});
