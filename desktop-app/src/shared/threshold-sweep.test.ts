import { describe, expect, it } from "vitest";
import { keptAtIndex, sweepIndex, sweepThresholds } from "./threshold-sweep";

describe("sweepThresholds", () => {
  it("runs from 0.10 to 0.80 in steps of 0.01", () => {
    const thresholds = sweepThresholds(0.22);
    expect(thresholds).toHaveLength(71);
    expect(thresholds[0]).toBe(0.1);
    expect(thresholds.at(-1)).toBe(0.8);
    // Plain two-decimal values, so the standard is found by equality.
    expect(thresholds).toContain(0.22);
    expect(thresholds).toContain(0.3);
  });

  it("adds a standard threshold off the grid or outside it, in order", () => {
    expect(sweepThresholds(0.225).slice(12, 15)).toEqual([0.22, 0.225, 0.23]);
    expect(sweepThresholds(0.05)[0]).toBe(0.05);
    expect(sweepThresholds(0.9).at(-1)).toBe(0.9);
  });
});

describe("sweepIndex and keptAtIndex", () => {
  it("finds the nearest swept threshold, the lower one on a tie", () => {
    const thresholds = [0.1, 0.2, 0.225, 0.3];
    expect(sweepIndex(thresholds, 0.21)).toBe(1);
    expect(sweepIndex(thresholds, 0.22)).toBe(2);
    expect(sweepIndex(thresholds, 0.15)).toBe(0);
    expect(sweepIndex(thresholds, 0.05)).toBe(0);
    expect(sweepIndex(thresholds, 0.9)).toBe(3);
  });

  it("reads one bit of a bitset, also past the first word", () => {
    expect(keptAtIndex([0b101], 0)).toBe(true);
    expect(keptAtIndex([0b101], 1)).toBe(false);
    expect(keptAtIndex([0, 0b10], 33)).toBe(true);
    expect(keptAtIndex([0xffffffff], 31)).toBe(true);
    // A shorter bitset holds nothing beyond its words.
    expect(keptAtIndex([0xffffffff], 40)).toBe(false);
  });
});
