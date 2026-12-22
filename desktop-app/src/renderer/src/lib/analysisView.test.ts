import { describe, expect, it } from "vitest";
import { analyse } from "@shared/analysis/assemble";
import type {
  ChainImage,
  ChainQuarter,
  ChainRow,
  FillMeasure,
} from "@shared/types";
import { EXAMPLE_QUERY, exampleInput } from "@renderer/test/exampleApi";
import {
  chainViews,
  defaultTicker,
  fillPoint,
  imagePoints,
  imageTotals,
  lineRuns,
  quarterPoints,
  reactionPoints,
  sortChains,
  usualFill,
  withheldQuarters,
} from "./analysisView";

const overview = analyse(exampleInput(), EXAMPLE_QUERY).overview();
const measured = analyse(
  exampleInput({ synthetic: false }),
  EXAMPLE_QUERY,
).overview();

const of = (ticker: string, from = overview): ChainQuarter[] =>
  from.quarters.filter((q) => q.ticker === ticker);

const measure = (change: Partial<FillMeasure>): FillMeasure => ({
  ...overview.quarters[0].change,
  ...change,
});

describe("fillPoint", () => {
  it("draws a full value, a thin one on request and never a zero for none", () => {
    expect(
      fillPoint(measure({ status: "ok", value: 2, se: 1, thin: null }), false),
    ).toEqual({ value: 2, se: 1, thin: false });
    const thin = measure({
      status: "thin",
      value: null,
      thin: { value: -3, se: 2 },
    });
    expect(fillPoint(thin, false)).toBeNull();
    expect(fillPoint(thin, true)).toEqual({ value: -3, se: 2, thin: true });
    expect(
      fillPoint(measure({ status: "none", value: null, thin: null }), true),
    ).toBeNull();
  });
});

describe("quarterPoints and lineRuns", () => {
  it("keeps a point per quarter and connects neighbours only", () => {
    const points = quarterPoints(of("EX1"), "change", false);
    expect(points).toHaveLength(of("EX1").length);
    // The first year has no quarter of the year before to compare with.
    expect(points[0].fill).toBeNull();
    const [run] = lineRuns(points);
    expect(run.every((p) => p.fill && !p.fill.thin)).toBe(true);

    const gapped = points.map((p, i) => (i === 20 ? { ...p, fill: null } : p));
    expect(lineRuns(gapped)).toHaveLength(lineRuns(points).length + 1);
  });

  it("breaks the line where a quarter is missing altogether", () => {
    const points = quarterPoints(of("EX1"), "level", false);
    const without = points.filter((_, i) => i !== 10);
    expect(lineRuns(without)).toHaveLength(2);
  });
});

describe("reactionPoints", () => {
  it("needs both a change and a return", () => {
    const points = reactionPoints(overview.quarters, false);
    expect(points.length).toBeGreaterThan(overview.pooled.n - 1);
    expect(points.some((p) => p.quarter.ticker === "EX7")).toBe(false);
    expect(points.some((p) => p.thin)).toBe(false);
    expect(reactionPoints(of("EX11"), true).every((p) => p.thin)).toBe(true);
  });

  it("holds back the held-out period of measured chains", () => {
    expect(withheldQuarters(overview.quarters)).toBe(0);
    expect(withheldQuarters(of("EX1", measured))).toBe(8);
    expect(
      reactionPoints(measured.quarters, false).some((p) => p.heldOut),
    ).toBe(false);
  });
});

describe("sortChains", () => {
  const tickers = (rows: ChainRow[]): Array<string | null> =>
    rows.map((r) => r.ticker);

  it("puts missing values last in both directions", () => {
    for (const descending of [true, false]) {
      const rows = sortChains(overview.chains, "return", descending);
      const values = rows.map((r) => r.latest?.return.value ?? null);
      const firstMissing = values.indexOf(null);
      expect(firstMissing).toBeGreaterThan(0);
      expect(values.slice(firstMissing).every((v) => v == null)).toBe(true);
    }
  });

  it("sorts tickers by their number and reports newest first", () => {
    expect(tickers(sortChains(overview.chains, "ticker", false))).toEqual(
      Array.from({ length: 12 }, (_, i) => `EX${i + 1}`),
    );
    const reports = sortChains(overview.chains, "report", true).flatMap(
      (r) => r.latest?.announcement?.acceptedAt ?? [],
    );
    expect(reports).toEqual([...reports].sort().reverse());
  });

  it("starts with what is not reported yet and ends with delisted shares", () => {
    const rows = sortChains(overview.chains, "report", true);
    expect(rows[0].latest?.announcementStatus).toBe("pending");
    expect(rows.at(-1)?.delistedIn).not.toBeNull();
  });
});

describe("defaultTicker", () => {
  it("opens the chain with the most usable quarters among those with prices", () => {
    expect(defaultTicker(overview.chains)).toBe("EX1");
    expect(defaultTicker([])).toBeNull();
    const unlisted = overview.chains.map((r) => ({ ...r, ticker: null }));
    expect(defaultTicker(unlisted)).toBeNull();
  });
});

describe("imageTotals", () => {
  it("sums images, pilot images and exclusions", () => {
    const { provenance } = overview;
    const [source] = provenance.sources;
    const totals = imageTotals({
      ...provenance,
      sources: [
        { ...source, images: 10, pilotOnly: true },
        { ...source, images: 5, pilotOnly: false },
      ],
      excluded: { "resolution-too-coarse": 2, "no-capture-date": 1 } as never,
    });
    expect(totals).toEqual({ images: 15, pilot: 10, excluded: 3 });
  });
});

describe("single images", () => {
  const image = (
    storeId: string,
    fill: number,
    typical: number,
  ): ChainImage => ({
    storeId,
    key: `${storeId} ${fill}`,
    date: "2024-05-01",
    fill,
    typical,
  });
  const images = [image("a", 40, 50), image("b", 30, 30), image("a", 60, 50)];

  it("are set against what is usual, and one alone against nothing", () => {
    expect(imagePoints(images).map((p) => [p.storeId, p.difference])).toEqual([
      ["a", -10],
      ["a", 10],
    ]);
    expect(usualFill(images)).toBe(40);
    expect(usualFill(images.slice(0, 1))).toBe(50);
    expect(usualFill([])).toBeNull();
  });

  it("open the chart until a quarter has enough stores", () => {
    const points = imagePoints(images);
    const full = of("EX1");
    expect(chainViews(full, points, false).first).toBe("change");
    const thin = full.map((q) => ({
      ...q,
      change: measure({
        status: "thin",
        value: null,
        thin: { value: 1, se: 1 },
      }),
      level: measure({ status: "none", value: null, thin: null }),
    }));
    expect(chainViews(thin, points, true)).toEqual({
      views: ["change", "images"],
      first: "images",
    });
    expect(chainViews(thin, [], true).first).toBe("change");
    expect(chainViews(thin, [], false)).toEqual({ views: [], first: null });
  });
});
