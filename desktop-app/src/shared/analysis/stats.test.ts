import { describe, expect, it } from "vitest";
import { chainEstimate, pooledEstimate, verdictOf } from "./estimates";
import {
  comparablePoints,
  fisherInterval,
  midRanks,
  pearson,
  pooledCorrelation,
  spearman,
  tQuantile975,
  type PooledPoint,
} from "./stats";

const X = [-3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2, 3];
const Y = [-2.1, 1, -3.2, 0.4, -1, 2.2, -0.6, 1.9, -1.4, 3, 0.7, 1.5];
const POINTS = X.map((x, i) => ({ x, y: Y[i] }));
const tested = {
  tested: true,
  marketAdjusted: true,
  measure: "fill",
} as const;

/** Reference vector C, pooled: 8 chains and 5 quarters. */
const POOLED: PooledPoint[] = [];
for (let f = 1; f <= 8; f++)
  for (let t = 1; t <= 5; t++) {
    const x = ((7 * f + 3 * t) % 11) - 5;
    const y = 0.2 * x + ((5 * f + 2 * t) % 7) - 3;
    POOLED.push({ chain: `F${f}`, quarter: `2024Q${t}`, x, y });
  }

describe("reference vector C", () => {
  it("one chain: r, its interval and the rank correlation", () => {
    const r = pearson(X, Y)!;
    const interval = fisherInterval(r, X.length)!;
    expect(r).toBeCloseTo(0.5353, 4);
    expect(interval.low).toBeCloseTo(-0.0558, 4);
    expect(interval.high).toBeCloseTo(0.8485, 4);
    expect(spearman(X, Y)).toBeCloseTo(0.5149, 4);
  });

  it("all chains: r less the quarters' means, leaving out one chain at a time", () => {
    const pooled = pooledCorrelation(POOLED)!;
    expect(pooled.r).toBeCloseTo(0.0472, 4);
    expect(pooled.se).toBeCloseTo(0.1369, 4);
    expect(pooled.low).toBeCloseTo(-0.2696, 4);
    expect(pooled.high).toBeCloseTo(0.3547, 4);
  });
});

describe("statistics", () => {
  it("knows the t distribution", () => {
    expect(tQuantile975(1)).toBeCloseTo(12.7062, 4);
    expect(tQuantile975(7)).toBeCloseTo(2.364624, 6);
    expect(tQuantile975(120)).toBeCloseTo(1.97993, 5);
  });

  it("shares ranks between ties", () => {
    expect(midRanks([10, 20, 20, 5])).toEqual([2, 3.5, 3.5, 1]);
  });

  it("has no coefficient for a constant series", () => {
    expect(pearson([1, 2, 3], [0.1, 0.1, 0.1])).toBeNull();
    expect(pearson([1], [1])).toBeNull();
    expect(fisherInterval(0.5, 3)).toBeNull();
    expect(fisherInterval(1, 20)).toBeNull();
  });

  it("compares only quarters with at least three chains", () => {
    const points = POOLED.filter(
      (p) => p.quarter !== "2024Q1" || p.chain <= "F2",
    );
    expect(comparablePoints(points)).toHaveLength(32);
  });
});

describe("estimates", () => {
  it("read the verdict from the interval alone", () => {
    expect(verdictOf({ low: 0.01, high: 0.9 })).toBe("points-to-link");
    expect(verdictOf({ low: -0.9, high: -0.01 })).toBe("points-to-link");
    expect(verdictOf({ low: -0.01, high: 0.95 })).toBe("no-clear-link");
  });

  it("need 12 quarters for a chain", () => {
    const eleven = chainEstimate(POINTS.slice(0, 11), tested);
    expect(eleven).toMatchObject({
      verdict: "too-few",
      r: null,
      n: 11,
      needed: 12,
      reason: "few-quarters",
    });
    const twelve = chainEstimate(POINTS, tested);
    expect(twelve.verdict).toBe("no-clear-link");
    expect(twelve.r).toBeCloseTo(0.5353, 4);
  });

  it("are given for the announcement window only", () => {
    const other = { ...tested, tested: false };
    expect(chainEstimate(POINTS, other)).toMatchObject({
      r: null,
      reason: "window-not-tested",
    });
    expect(pooledEstimate(POOLED, other).reason).toBe("window-not-tested");
  });

  it("need 8 chains and 40 chain-quarters pooled", () => {
    expect(pooledEstimate(POOLED, tested)).toMatchObject({
      verdict: "no-clear-link",
      n: 40,
      chains: 8,
      rho: null,
    });
    expect(
      pooledEstimate(
        POOLED.filter((p) => p.chain !== "F8"),
        tested,
      ),
    ).toMatchObject({ r: null, reason: "few-chains" });
    expect(pooledEstimate(POOLED.slice(1), tested)).toMatchObject({
      r: null,
      reason: "few-quarters",
    });
  });

  it("have no coefficient without variation", () => {
    const flat = POINTS.map((p) => ({ ...p, x: 1 }));
    expect(chainEstimate(flat, tested).reason).toBe("no-variation");
  });
});
