import { describe, expect, it } from "vitest";
import {
  linearScale,
  linePath,
  nearestIndex,
  niceAxis,
  timeTicks,
} from "./scale";

describe("linearScale", () => {
  it("maps the domain onto the range, also an empty one", () => {
    const scale = linearScale([0, 10], [100, 0]);
    expect([scale(0), scale(5), scale(10)]).toEqual([100, 50, 0]);
    expect(linearScale([3, 3], [0, 10])(3)).toBe(0);
  });
});

describe("niceAxis", () => {
  it("ends on ticks and holds every value", () => {
    const { domain, ticks, digits } = niceAxis([31, 67]);
    expect(domain).toEqual([30, 70]);
    expect(ticks).toEqual([30, 40, 50, 60, 70]);
    expect(digits).toBe(0);
  });

  it("puts zero in the middle or keeps it in view", () => {
    expect(niceAxis([-2, 7], { symmetric: true }).domain).toEqual([-10, 10]);
    expect(niceAxis([20, 40], { zero: true }).domain[0]).toBe(0);
  });

  it("copes with no value, one value and small steps", () => {
    expect(niceAxis([]).domain).toEqual([0, 1]);
    expect(niceAxis([4]).ticks).toContain(4);
    expect(niceAxis([0.1, 0.4]).digits).toBeGreaterThan(0);
  });
});

describe("timeTicks", () => {
  const span = (from: number, to: number): [number, number] => [
    Date.UTC(from, 0, 1),
    Date.UTC(to, 0, 1),
  ];

  it("shows quarters when there is room and thins years when there is none", () => {
    expect(timeTicks(span(2024, 2026), 900).map((x) => x.month)).toEqual([
      1, 4, 7, 10, 1, 4, 7, 10, 1,
    ]);
    const thinned = timeTicks(span(2016, 2027), 250).map((x) => x.year);
    expect(thinned[1] - thinned[0]).toBe(3);
  });
});

describe("nearestIndex and linePath", () => {
  it("finds the nearest value and draws straight lines", () => {
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
    expect(nearestIndex([], 1)).toBe(-1);
    expect(
      linePath([
        [0, 1],
        [2, 3.14],
      ]),
    ).toBe("M0.0 1.0L2.0 3.1");
  });
});
