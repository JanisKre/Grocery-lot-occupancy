import { describe, expect, it } from "vitest";
import { archived, counted } from "../image-series.test-support";
import type { SeriesScene } from "../image-series";
import {
  AnalysisOverviewSchema,
  ChainAnalysisSchema,
  QuarterAnalysisSchema,
  type AnalysisQuery,
  type FillBasis,
  type Store,
} from "../types";
import { analyse, type AnalysisInput, type StoredPrices } from "./assemble";
import { addDays, dayNumber, weekday } from "./dates";
import { dayAdjusted, holidayWindow, type DayImage } from "./day-effects";
import { buildExample } from "./example";
import { generator } from "./random";
import { regionCoverage, regionOf } from "./regions";
import { closedDays, type DayFill } from "./robustness";
import { sceneAdjusted, type SceneImage } from "./scene-peers";
import { powerOf } from "./stats";

const NOW = "2026-01-15T12:00:00Z";
const ENDS = [2021, 2022, 2023, 2024].flatMap((y) => [
  `${y}-03-31`,
  `${y}-06-30`,
  `${y}-09-30`,
  `${y}-12-31`,
]);

const query = (extra: Partial<AnalysisQuery> = {}): AnalysisQuery => ({
  watchlistId: "w1",
  window: "announcement",
  knowledge: "hindsight",
  includeHeldOut: false,
  ...extra,
});

/** 40 stores a chain, all chains side by side, one image a quarter. */
function panel(
  tickers: string[],
  fillOf: (ticker: string, day: string, n: number) => number,
  dayOf: (n: number, quarter: number) => number,
  published: (ticker: string, day: string) => string | null = (_, day) =>
    addDays(day, 5),
): AnalysisInput {
  const scenes = new Map<string, SeriesScene[]>();
  const stores = tickers.flatMap((ticker, t) =>
    Array.from({ length: 40 }, (_, n): Store => {
      const id = `${ticker}-${n}`;
      scenes.set(
        id,
        ENDS.slice(1).map((end, q) => {
          const day = addDays(end, -dayOf(n, q));
          const count = Math.round(1000 * fillOf(ticker, day, n));
          return counted(
            archived(day, "Vantor", { publishedAt: published(ticker, day) }),
            [count + 1, count, count - 1],
            { outline: { kind: "current", areaSqm: 30_000 } },
          );
        }),
      );
      return {
        id,
        name: id,
        chain: ticker,
        ticker,
        state: n % 2 ? "OH" : "TX",
        lat: 30 + n / 2 + t / 100,
        lon: -90,
        source: "catalogue",
        addedAt: NOW,
        ownLot: true,
        lot: {
          polygon: { type: "Polygon", coordinates: [] },
          areaSqm: 30_000,
          source: "osm",
          date: "2026-01-01",
          needsCheck: false,
        },
      };
    }),
  );
  return {
    synthetic: false,
    stores,
    scenes,
    reference: {
      firms: new Map(
        tickers.map((t) => [
          t,
          { name: t, segment: "food_consumables", delistedIn: null },
        ]),
      ),
      periods: new Map(tickers.map((t) => [t, ENDS])),
      filings: new Map(
        tickers.map((t) => [
          t,
          ENDS.map((end) => ({
            accession: end,
            acceptedAt: `${addDays(end, 30)}T12:00:00Z`,
          })),
        ]),
      ),
    },
    picks: new Map(),
    prices: new Map(),
    market: null,
    instrument: { detector: "lot_vehicles 1", threshold: 0.3 },
    customDetector: false,
    opened: new Set(),
    specification: { version: "0.3", frozen: false },
    now: NOW,
  };
}

const spread = (n: number, q: number): number => 1 + ((n * 7 + q * 11) % 80);
const lastQuarter = (
  input: AnalysisInput,
  extra: Partial<AnalysisQuery>,
  ticker = "AAA",
): NonNullable<ReturnType<ReturnType<typeof analyse>["quarter"]>> =>
  analyse(input, query(extra)).quarter(ticker, "2024-09-30")!;

describe("the day-adjusted measure", () => {
  // Fuller at the weekend; since 2024 two points fuller on every day.
  const weekend = (_: string, day: string): number =>
    0.4 + (weekday(day) % 6 === 0 ? 0.2 : 0) + (day >= "2024" ? 0.02 : 0);

  it("takes the weekday out and names itself", () => {
    const input = panel(["AAA", "BBB"], weekend, spread);
    const raw = lastQuarter(input, {});
    const adjusted = lastQuarter(input, { measure: "day-adjusted" });
    expect(raw.provenance.measure).toBe("fill");
    expect(raw.provenance.limitations).toContain("no-weekday-adjustment");
    expect(adjusted.provenance.measure).toBe("day-adjusted");
    expect(adjusted.provenance.limitations).not.toContain(
      "no-weekday-adjustment",
    );
    const off = (q: typeof raw): number =>
      Math.abs(q.quarter.change.value! - 2);
    expect(off(adjusted)).toBeLessThan(0.5);
    expect(adjusted.quarter.change.se!).toBeLessThan(raw.quarter.change.se!);
    expect(QuarterAnalysisSchema.safeParse(adjusted).success).toBe(true);
  });

  it("leaves the value missing where a pass is the only one of its weekday", () => {
    // All stores on one day per quarter: 15 days for seven weekdays.
    const input = panel(["AAA"], weekend, () => 40);
    expect(lastQuarter(input, {}).quarter.change.value).not.toBeNull();
    const { quarter, provenance } = lastQuarter(input, {
      measure: "day-adjusted",
    });
    expect(quarter.change).toMatchObject({ status: "none", value: null });
    expect(provenance.excluded).toEqual({ "day-effect-unknown": 80 });
  });

  it("says that effects rest on later images when only known ones count", () => {
    const { limitations } = lastQuarter(panel(["AAA"], weekend, spread), {
      measure: "day-adjusted",
      knowledge: "known",
    }).provenance;
    expect(limitations).toContain("day-effects-in-hindsight");
  });

  it("knows the holiday windows", () => {
    const days = Array.from({ length: 366 }, (_, i) =>
      addDays("2024-01-01", i),
    );
    const windows = days.filter((d) => holidayWindow(d) != null);
    expect(windows).toHaveLength(1 + 5 + 4 + 4 + 4 + 5 + 4 + 7 + 1 + 6);
    expect(holidayWindow("2024-03-28")).toBe("easter");
    expect(holidayWindow("2024-12-01")).toBe("thanksgiving");
    expect(holidayWindow("2025-01-01")).toBe("after-christmas");
  });

  it("is quick for thousands of stores", () => {
    const random = generator(1);
    const images: DayImage[] = Array.from({ length: 100_000 }, (_, i) => ({
      firm: `F${(i % 20_000) % 38}`,
      store: `${i % 20_000}`,
      captured: addDays("2017-01-01", Math.floor(random() * 3_500)),
      sourceClass: random() < 0.3 ? "orthophoto" : "satellite",
      fill: random(),
    }));
    const start = performance.now();
    const values = dayAdjusted(images);
    expect(performance.now() - start).toBeLessThan(5_000);
    const known = values.filter((v) => v != null).length;
    expect(known).toBeGreaterThan(0.95 * images.length);
  });
});

describe("the scene-adjusted measure", () => {
  it("takes out what the stores of one image share", () => {
    // Every day has its own weather; since 2024 AAA gains five points.
    const weather = (ticker: string, day: string): number =>
      0.4 +
      (dayNumber(day) % 13) / 100 +
      (ticker === "AAA" && day >= "2024" ? 0.05 : 0);
    const input = panel(["AAA", "BBB"], weather, spread);
    const of = (ticker: string): number =>
      lastQuarter(input, { measure: "scene-adjusted" }, ticker).quarter.change
        .value!;
    expect(of("AAA")).toBeCloseTo(5);
    expect(of("BBB")).toBeCloseTo(-5);
  });

  it("leaves out images without another chain", () => {
    const { quarter, provenance } = lastQuarter(
      panel(["AAA"], () => 0.4, spread),
      { measure: "scene-adjusted" },
    );
    expect(quarter.change.status).toBe("none");
    expect(provenance.excluded).toEqual({ "no-scene-peer": 80 });
    expect(provenance.limitations).toContain("no-weekday-adjustment");
  });

  it("is known only once its neighbours' images are", () => {
    const input = panel(
      ["AAA", "BBB"],
      () => 0.4,
      spread,
      (ticker, day) => (ticker === "BBB" ? null : addDays(day, 5)),
    );
    const pairs = (measure: FillBasis): number =>
      lastQuarter(input, { measure }).quarter.pairs.known;
    expect(pairs("fill")).toBe(40);
    expect(pairs("scene-adjusted")).toBe(0);
  });

  it("looks 15 km far, at other chains in the same image", () => {
    const at = (
      firm: string,
      lat: number,
      scene = "s",
      fill = 0.3,
    ): SceneImage => ({
      firm,
      scene,
      lat,
      lon: -100,
      fill,
    });
    expect(
      sceneAdjusted([
        at("A", 40, "s", 0.5),
        at("A", 40.01),
        at("B", 40.2), // 22 km from the first, 21 km from the second
        at("B", 40.01, "other"),
      ]),
    ).toEqual([null, null, null, null]);
    const [near] = sceneAdjusted([at("A", 40, "s", 0.5), at("B", 40.1)]);
    expect(near!.value).toBeCloseTo(0.2);
    expect(near!.peers).toEqual([1]);
  });
});

describe("what a figure rests on", () => {
  it("compares regions of the stores with a pair and of all", () => {
    const stores = panel(["AAA"], () => 0.4, spread).stores.slice(1);
    const more = [
      ...stores,
      { ...stores[0], id: "x", state: "CA" },
      { ...stores[0], id: "y", state: null },
    ];
    const paired = new Set(stores.map((s) => s.id));
    expect(regionCoverage(more, paired)).toEqual([
      { region: "midwest", stores: 20, paired: 20 },
      { region: "south", stores: 19, paired: 19 },
      { region: "west", stores: 1, paired: 0 },
      { region: "unknown", stores: 1, paired: 0 },
    ]);
    expect(regionOf({ state: "PR" })).toBe("unknown");
  });

  it("gives an interval and other weights with a value only", () => {
    const input = panel(
      ["AAA"],
      (_, day, n) => 0.4 + (day >= "2024" ? n / 1000 : 0),
      spread,
    );
    const { interval, weights, quarter, regions } = lastQuarter(input, {});
    expect(quarter.change.value).toBeCloseTo(1.95);
    expect(interval!.low).toBeLessThan(1.95);
    expect(interval!.high).toBeGreaterThan(1.95);
    expect(weights.equal).toBeCloseTo(1.95);
    expect(weights.region).toBeCloseTo(1.95);
    expect(regions.map((r) => r.paired)).toEqual([20, 20]);
    const few = { ...input, stores: input.stores.slice(0, 29) };
    expect(lastQuarter(few, {})).toMatchObject({
      interval: null,
      weights: { equal: null, region: null },
    });
  });

  it("states what a number of quarters can show", () => {
    const { detectable, needed } = powerOf(12);
    expect(detectable).toBeCloseTo(0.732, 3);
    expect(needed).toEqual([
      { r: 0.1, n: 783 },
      { r: 0.3, n: 85 },
      { r: 0.5, n: 30 },
    ]);
    expect(powerOf(3).detectable).toBeNull();
  });
});

describe("the checks beside the estimate", () => {
  const example = buildExample();

  it("are given for one chain and for all, and fit their schemas", () => {
    for (const measure of ["fill", "day-adjusted", "scene-adjusted"] as const) {
      const analysis = analyse(example, query({ measure }));
      const overview = analysis.overview();
      AnalysisOverviewSchema.parse(overview);
      ChainAnalysisSchema.parse(analysis.chain("EX1"));
      expect(overview.pooled.measure).toBe(measure);
    }
    const { robustness, pooled } = analyse(example, query()).overview();
    expect(robustness!.shifts.map((s) => s.shift)).toEqual([
      "quarter-later",
      "two-years-later",
    ]);
    const other = robustness!.otherChain!;
    expect(other).toMatchObject({ reason: null, draws: 999 });
    expect(other.low!).toBeLessThan(other.median!);
    expect(other.median!).toBeLessThan(other.high!);
    // The example is built with a link; another chain's fill has none of it.
    expect(pooled.verdict).toBe("points-to-link");
    expect(other.r!).toBeGreaterThan(other.high!);
    expect(analyse(example, query()).overview().robustness).toEqual(robustness);
  });

  it("say nothing of other windows", () => {
    const { robustness } = analyse(
      example,
      query({ window: "drift" }),
    ).overview();
    expect(robustness).toBeNull();
  });

  it("never touch the held-out period, opened or not", () => {
    const real: AnalysisInput = { ...example, synthetic: false };
    const tickers = [...example.reference.firms.keys()];
    const closed = analyse(real, query()).overview();
    const open = analyse(
      { ...real, opened: new Set(tickers) },
      query({ includeHeldOut: true }),
    ).overview();
    expect(closed.quarters.some((q) => q.heldOut)).toBe(true);
    expect(open.robustness).toEqual(closed.robustness);
    // Other prices from 2025 on change nothing either.
    const cut = (series: StoredPrices): number[] =>
      series.closes.map((c, i) =>
        series.dates[i] >= "2025-04-01" ? 3 + (i % 7) : c,
      );
    const prices = new Map(
      [...real.prices].map(([t, p]) => [t, { ...p, closes: cut(p) }]),
    );
    expect(analyse({ ...real, prices }, query()).overview().robustness).toEqual(
      closed.robustness,
    );
  });

  it("read the closing days from ten images on", () => {
    const image = (n: number, fill: number): DayFill => ({
      store: `s${n}`,
      fill,
    });
    const nine = Array.from({ length: 9 }, (_, n) => image(n, 3));
    const open = [image(0, 50), image(1, 60), image(99, 5)];
    expect(closedDays(nine, open)).toEqual({
      images: 9,
      stores: 9,
      needed: 10,
      fill: null,
      openFill: null,
    });
    expect(closedDays([...nine, image(0, 3)], open)).toMatchObject({
      images: 10,
      stores: 9,
      fill: 3,
      openFill: 55,
    });
  });

  it("find closing days among the images of a chain", () => {
    // Christmas Day is six days before the year's last quarter end.
    const input = panel(
      ["WMT"],
      (_, day) => (day.endsWith("12-25") ? 0.02 : 0.5),
      () => 6,
    );
    const { robustness } = analyse(input, query()).chain("WMT")!;
    expect(robustness!.closedDays).toMatchObject({
      images: 160,
      stores: 40,
      openFill: 50,
    });
    expect(robustness!.closedDays.fill).toBeCloseTo(2);
  });
});
