import { describe, expect, it } from "vitest";
import {
  MIN_PAIRS,
  fillMeasure,
  sameStoreChanges,
  storeFills,
  type FillImage,
  type StoreValue,
} from "./fill";
import {
  calendarQuarterOf,
  inStudyWindow,
  quarterIndex,
  yearEarlierIndex,
} from "./fiscal";
import { addDays } from "./dates";

// The cases of research/measurement/tests/test_fill.py: quarter ends 91 days
// apart; index 4 ends one year (364 days) after index 0.
const ENDS = Array.from({ length: 10 }, (_, i) =>
  addDays("2020-01-31", 91 * i),
);

function image(quarter: number, extra: Partial<FillImage> = {}): FillImage {
  return {
    store: "s1",
    captured: addDays(ENDS[quarter], -10),
    sourceClass: "satellite",
    outline: "current",
    count: 50,
    capacity: 100,
    ...extra,
  };
}

const changes = (images: FillImage[], quarter = 5): StoreValue[] =>
  sameStoreChanges(images, ENDS).get(quarter) ?? [];

describe("fiscal quarters", () => {
  it("count the end day to its quarter and the next day to the next", () => {
    expect(quarterIndex(ENDS, ENDS[3])).toBe(3);
    expect(quarterIndex(ENDS, addDays(ENDS[3], 1))).toBe(4);
  });

  it("exist neither up to the first end nor after the last", () => {
    expect(quarterIndex(ENDS, ENDS[0])).toBeNull();
    expect(quarterIndex(ENDS, addDays(ENDS[9], 1))).toBeNull();
    expect(quarterIndex([], ENDS[3])).toBeNull();
  });

  it("have no quarter and no pair where an end is missing", () => {
    const gap = ENDS.filter((_, i) => i !== 3);
    expect(quarterIndex(gap, ENDS[3])).toBeNull(); // 182 days
    expect(yearEarlierIndex(gap, 5)).toBeNull(); // spans five quarters
  });

  it("still pair in a year of 53 weeks", () => {
    const ends = [0, 91, 182, 273, 371, 462].map((d) =>
      addDays("2020-01-31", d),
    );
    expect(yearEarlierIndex(ends, 5)).toBe(1);
  });

  it("are filed under the calendar quarter of their midpoint", () => {
    expect(calendarQuarterOf("2023-12-31", "2024-03-31")).toBe("2024Q1");
    expect(calendarQuarterOf("2024-01-27", "2024-05-04")).toBe("2024Q1");
    expect(calendarQuarterOf("2023-10-31", "2024-01-31")).toBe("2023Q4");
    expect(inStudyWindow("2016-12-31")).toBe(false);
    expect(inStudyWindow("2017-01-01")).toBe(true);
    expect(inStudyWindow("2026-10-31")).toBe(false);
  });
});

describe("same-store changes", () => {
  it("are this quarter less four quarters earlier", () => {
    const rows = changes([image(5), image(1, { count: 40 })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].value).toBeCloseTo(0.1);
  });

  it("average the images of a quarter first", () => {
    const rows = changes([
      image(5, { count: 60 }),
      image(5, { count: 40, captured: ENDS[5] }),
      image(1, { count: 40 }),
    ]);
    expect(rows[0].value).toBeCloseTo(0.1);
  });

  it("never pair across source classes, outlines or with the last quarter", () => {
    expect(
      changes([image(5), image(1, { sourceClass: "orthophoto" })]),
    ).toEqual([]);
    expect(
      changes([image(5), image(1, { outline: "until:2021-01-01" })]),
    ).toEqual([]);
    expect(changes([image(5), image(4)])).toEqual([]);
  });

  it("count a store with a pair in both classes once", () => {
    const rows = changes([
      image(5, { count: 50 }),
      image(1, { count: 40 }),
      image(5, { count: 70, sourceClass: "orthophoto" }),
      image(1, { count: 40, sourceClass: "orthophoto" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].value).toBeCloseTo(0.2);
  });
});

describe("chain-quarter figures", () => {
  const pairs = (
    n: number,
    change = 0.1,
    capacity = 100,
    first = 0,
  ): FillImage[] =>
    Array.from({ length: n }, (_, i) => {
      const store = `s${first + i}`;
      return [
        image(5, { store, capacity, count: (0.4 + change) * capacity }),
        image(1, { store, capacity, count: 0.4 * capacity }),
      ];
    }).flat();

  it("have a value from 30 pairs on", () => {
    const short = fillMeasure(changes(pairs(29)));
    expect(short).toMatchObject({ status: "thin", value: null, se: null });
    expect(short.n).toBe(29);
    expect(short.thin!.value).toBeCloseTo(10);
    const enough = fillMeasure(changes(pairs(MIN_PAIRS)));
    expect(enough).toMatchObject({ status: "ok", n: 30, thin: null });
    expect(enough.value).toBeCloseTo(10);
    expect(enough.se).toBeCloseTo(0);
  });

  it("give only the number below 5 pairs, and never 0 for none", () => {
    expect(fillMeasure(changes(pairs(5))).status).toBe("thin");
    expect(fillMeasure(changes(pairs(4)))).toEqual({
      status: "too-few",
      value: null,
      se: null,
      thin: null,
      n: 4,
      needed: 30,
    });
    expect(fillMeasure([])).toMatchObject({ status: "none", value: null });
  });

  it("weight by capacity", () => {
    const rows = changes([...pairs(15, 0.1, 300), ...pairs(15, -0.1, 100, 15)]);
    expect(fillMeasure(rows).value).toBeCloseTo(5);
  });

  it("have the usual standard error with equal weights", () => {
    const rows = changes([...pairs(15, 0.1), ...pairs(15, -0.1, 100, 15)]);
    const sd = Math.sqrt((30 * 0.01) / 29);
    expect(fillMeasure(rows).se).toBeCloseTo((100 * sd) / Math.sqrt(30));
  });
});

describe("reference vector A", () => {
  const ends = [
    "2022-12-31",
    "2023-03-31",
    "2023-06-30",
    "2023-09-30",
    "2023-12-31",
    "2024-03-31",
  ];
  const row = (
    store: string,
    capacity: number,
    captured: string,
    count: number,
    extra: Partial<FillImage> = {},
  ): FillImage => ({
    store,
    capacity,
    captured,
    count,
    sourceClass: "satellite",
    outline: "current",
    ...extra,
  });
  const ortho = { sourceClass: "orthophoto" } as const;
  const images = [
    row("A", 200, "2023-02-10", 80),
    row("A", 200, "2024-01-15", 90),
    row("A", 200, "2024-03-31", 100),
    row("B", 100, "2023-03-01", 40, ortho),
    row("B", 100, "2024-03-05", 35, ortho),
    row("B", 100, "2023-01-20", 50),
    row("B", 100, "2024-02-20", 47),
    row("C", 400, "2023-03-31", 240),
    row("C", 400, "2024-02-02", 220),
    row("D", 150, "2023-02-02", 60, { outline: "until:2023-06-01" }),
    row("D", 150, "2024-02-02", 90),
    row("E", 120, "2023-02-02", 30, ortho),
    row("E", 120, "2024-02-02", 60),
  ];
  const rows = sameStoreChanges(images, ends).get(5)!;

  it("gives the three stores' changes", () => {
    expect(
      rows.map((r) => [r.store, Number((100 * r.value).toFixed(4))]),
    ).toEqual([
      ["A", 7.5],
      ["B", -4],
      ["C", -5],
    ]);
    expect(storeFills(images, ends).get(5)).toHaveLength(5);
  });

  it("gives the change of the chain, or none below the minimum", () => {
    const three = fillMeasure(rows, 3);
    expect(three.value).toBeCloseTo(-1.2857, 4);
    expect(three.se).toBeCloseTo(4.0539, 4);
    expect(three.n).toBe(3);
    expect(fillMeasure(rows)).toMatchObject({ value: null, n: 3 });
  });
});
