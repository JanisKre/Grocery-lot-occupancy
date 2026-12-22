import { describe, expect, it } from "vitest";
import type { SeriesScene } from "../image-series";
import { archived, counted } from "../image-series.test-support";
import {
  AnalysisOverviewSchema,
  ChainAnalysisSchema,
  QuarterAnalysisSchema,
  type AnalysisQuery,
  type ChainQuarter,
  type ChainRow,
  type Store,
} from "../types";
import {
  analyse,
  pickKey,
  type AnalysisInput,
  type StoredPrices,
} from "./assemble";
import type { Filing } from "./announcements";
import { addDays, weekday } from "./dates";

const NOW = "2026-01-15T12:00:00Z";
const DETECTOR = "lot_vehicles 1";

// --- A small panel: 30 stores per chain, one image per quarter --------------------

const ENDS = [2022, 2023, 2024, 2025].flatMap((y) => [
  `${y}-03-31`,
  `${y}-06-30`,
  `${y}-09-30`,
  `${y}-12-31`,
]);

const QUERY: AnalysisQuery = {
  watchlistId: "w1",
  window: "announcement",
  knowledge: "hindsight",
  includeHeldOut: false,
};

function store(ticker: string | null, n: number, extra = {}): Store {
  return {
    id: `${ticker}-${n}`,
    name: `${ticker} ${n}`,
    chain: `Chain ${ticker}`,
    ticker,
    state: "OH",
    lat: 39,
    lon: -84,
    source: "catalogue",
    addedAt: NOW,
    ownLot: true,
    lot: {
      polygon: { type: "Polygon", coordinates: [] },
      areaSqm: 3_000,
      source: "osm",
      date: "2026-01-01",
      needsCheck: false,
    },
    ...extra,
  };
}

/** Counted 40 days before the quarter's end, public 10 days later. */
function scene(
  end: string,
  count: number,
  published: string | null = addDays(end, -30),
  extra: Partial<SeriesScene> = {},
): SeriesScene {
  return counted(
    archived(addDays(end, -40), "Vantor", { publishedAt: published }),
    [count + 2, count, count - 2],
    extra,
  );
}

function prices(symbol: string, role: "chain" | "market"): StoredPrices {
  const dates: string[] = [];
  const closes: number[] = [];
  for (let day = "2021-12-01", i = 0; day < "2026-01-15"; day = addDays(day, 1))
    if (weekday(day) % 6 !== 0) {
      dates.push(day);
      closes.push(100 + (role === "market" ? 0 : Math.sin(i++) * 3));
    }
  return {
    symbol,
    adjusted: true,
    dates,
    closes,
    info: {
      symbol,
      role,
      source: "file",
      sourceName: `${symbol}.csv`,
      retrievedAt: NOW,
      hash: "00",
      adjusted: true,
      jumps: [],
      days: dates.length,
      from: dates[0],
      to: dates[dates.length - 1],
    },
  };
}

/** One report 30 days after each quarter's end, before the opening. */
const reports = (ends: readonly string[]): Filing[] =>
  ends
    .map((end) => ({
      accession: `f-${end}`,
      acceptedAt: `${addDays(end, 30)}T12:00:00Z`,
    }))
    .filter((f) => f.acceptedAt < NOW);

function panel(
  tickers: string[] = ["AAA"],
  extra: Partial<AnalysisInput> = {},
): AnalysisInput {
  const stores = tickers.flatMap((t) =>
    Array.from({ length: 30 }, (_, n) => store(t, n)),
  );
  return {
    synthetic: false,
    stores,
    scenes: new Map(
      stores.map((s) => [
        s.id,
        ENDS.slice(1).map((end, q) =>
          scene(end, 40 + q + tickers.indexOf(s.ticker!) * (q % 5)),
        ),
      ]),
    ),
    reference: {
      firms: new Map(
        tickers.map((t) => [
          t,
          { name: `Firm ${t}`, segment: "food_consumables", delistedIn: null },
        ]),
      ),
      periods: new Map(tickers.map((t) => [t, ENDS])),
      filings: new Map(tickers.map((t) => [t, reports(ENDS)])),
    },
    picks: new Map(),
    prices: new Map(tickers.map((t) => [t, prices(t, "chain")])),
    market: prices("SPY", "market"),
    instrument: { detector: DETECTOR, threshold: 0.3 },
    customDetector: false,
    opened: new Set(),
    specification: { version: "0.2", frozen: false },
    now: NOW,
    ...extra,
  };
}

const quarterOf = (
  input: AnalysisInput,
  periodEnd: string,
  query: AnalysisQuery = QUERY,
  ticker = "AAA",
): ChainQuarter =>
  analyse(input, query)
    .chain(ticker)!
    .quarters.find((q) => q.periodEnd === periodEnd)!;

// --- Tests --------------------------------------------------------------------------

describe("a chain-quarter", () => {
  it("joins fill, change, report and return", () => {
    const quarter = quarterOf(panel(), "2024-03-31");
    // Images count from 2022 Q2 on: 47 in this quarter, 43 a year earlier.
    expect(quarter).toMatchObject({
      previousEnd: "2023-12-31",
      yearEarlierEnd: "2023-03-31",
      calendarQuarter: "2024Q1",
      heldOut: false,
      level: { status: "ok", n: 30 },
      change: { status: "ok", n: 30 },
      announcementStatus: "found",
      announcement: { dayZero: "2024-04-30" },
      return: { reason: null, marketAdjusted: true },
      inEstimate: true,
    });
    expect(quarter.level.value).toBeCloseTo(47);
    expect(quarter.change.value).toBeCloseTo(4);
    expect(quarterOf(panel(), "2023-03-31").change.status).toBe("none");
  });

  it("does not follow the map's threshold or a count by hand", () => {
    const input = panel();
    const before = quarterOf(input, "2024-03-31").change;
    const scenes = new Map(
      [...input.scenes].map(([id, list]) => [
        id,
        list.map((s) => ({
          ...s,
          review: { handCount: 999, reviewedAt: NOW },
        })),
      ]),
    );
    expect(quarterOf({ ...input, scenes }, "2024-03-31").change).toEqual(
      before,
    );
  });

  it("with 29 pairs is thin and enters no estimate", () => {
    const input = panel();
    const thin = { ...input, stores: input.stores.slice(1) };
    const quarter = quarterOf(thin, "2024-03-31");
    expect(quarter.change).toMatchObject({ status: "thin", value: null });
    expect(quarter.return.value).not.toBeNull();
    expect(quarter.inEstimate).toBe(false);
    expect(analyse(thin, QUERY).chain("AAA")!.row.estimate.n).toBe(0);
  });

  it("says why a report is missing: pending, none, or a choice to make", () => {
    const input = panel();
    const last = quarterOf(input, "2025-12-31");
    expect(last.announcementStatus).toBe("pending");
    expect(last.return).toMatchObject({ value: null, reason: "held-out" });

    const filings = reports(ENDS).filter((f) => !f.accession.includes("2024"));
    const reference = { ...input.reference, filings: new Map() };
    reference.filings.set("AAA", filings);
    const none = quarterOf({ ...input, reference }, "2024-03-31");
    expect(none.announcementStatus).toBe("missing");
    expect(none.return.reason).toBe("no-announcement");

    const second = { accession: "f2", acceptedAt: "2024-05-06T12:00:00Z" };
    const both = {
      ...input,
      reference: {
        ...input.reference,
        filings: new Map([["AAA", [...reports(ENDS), second]]]),
      },
    };
    const pick = quarterOf(both, "2024-03-31");
    expect(pick.announcementStatus).toBe("pick");
    expect(pick.return.reason).toBe("pick-announcement");
    expect(pick.announcementChoices).toHaveLength(2);
    const picked = quarterOf(
      { ...both, picks: new Map([[pickKey("AAA", "2024-03-31"), "f2"]]) },
      "2024-03-31",
    );
    expect(picked.announcement?.accession).toBe("f2");
    expect(picked.return.value).not.toBeNull();
  });
});

describe("known before the report", () => {
  const known: AnalysisQuery = { ...QUERY, knowledge: "known" };

  it("needs both images of a pair to be public before the window", () => {
    const input = panel();
    // The first store's image a year earlier is published on the window's
    // first day (one trading day before the report), the second's a day before.
    const first = "2024-04-29";
    const change = (id: string, published: string | null): void => {
      const list = input.scenes
        .get(id)!
        .map((s) =>
          s.image.capturedAt === addDays("2023-03-31", -40)
            ? scene("2023-03-31", 43, published)
            : s,
        );
      (input.scenes as Map<string, SeriesScene[]>).set(id, list);
    };
    change("AAA-0", first);
    change("AAA-1", addDays(first, -1));
    change("AAA-2", null);
    const quarter = quarterOf(input, "2024-03-31", known);
    expect(quarter.pairs).toEqual({ all: 30, known: 28 });
    expect(quarter.change).toMatchObject({ status: "thin", n: 28 });
    expect(quarterOf(input, "2024-03-31").change.n).toBe(30);

    const detail = analyse(input, known).quarter("AAA", "2024-03-31")!;
    expect(detail.provenance.excluded).toEqual({ "not-known-in-time": 2 });
    const image = detail.stores
      .find((s) => s.storeId === "AAA-0")!
      .images.find((i) => i.leg === "year-earlier")!;
    expect(image.excluded).toBe("not-known-in-time");
  });
});

describe("the held-out period", () => {
  const isHeldOut = (q: ChainQuarter): boolean => q.periodEnd >= "2025-01-01";

  it("shows the fill, but sends no return and no later price", () => {
    const input = panel();
    const analysis = analyse(input, { ...QUERY, includeHeldOut: true });
    const chain = analysis.chain("AAA")!;
    const held = [...chain.quarters, ...analysis.overview().quarters].filter(
      isHeldOut,
    );
    expect(held).toHaveLength(8);
    for (const q of held) {
      expect(q.change.value).not.toBeNull();
      for (const measure of [q.return, q.quarterReturn])
        expect(measure).toMatchObject({
          value: null,
          own: null,
          from: null,
          to: null,
          reason: "held-out",
        });
    }
    expect(chain.prices!.withheldAfter).toBe("2024-12-31");
    expect(chain.prices!.points.at(-1)![0]).toBe("2024-12-31");
    expect(chain.prices!.reportCloses).toMatchObject({
      "2024-09-30": expect.any(Number) as number,
      // Reported in January 2025, and all later ones.
      "2024-12-31": null,
      "2025-03-31": null,
    });
    expect(analysis.overview().chains[0].latest!.return.value).toBeNull();
    expect(
      analysis.quarter("AAA", "2025-03-31")!.quarter.return.value,
    ).toBeNull();
  });

  it("does not price a report from before the first close", () => {
    const input = panel();
    const prices = input.prices.get("AAA")!;
    const at = prices.dates.findIndex((d) => d >= "2024-06-01");
    const late = {
      ...prices,
      dates: prices.dates.slice(at),
      closes: prices.closes.slice(at),
    };
    const { reportCloses } = analyse(
      { ...input, prices: new Map([["AAA", late]]) },
      QUERY,
    ).chain("AAA")!.prices!;
    expect(reportCloses["2024-03-31"]).toBeNull();
    expect(reportCloses["2024-06-30"]).toBeGreaterThan(0);
  });

  it("opened, is shown on request, marked, and never enters an estimate", () => {
    const input = panel(["AAA"], { opened: new Set(["AAA"]) });
    expect(quarterOf(input, "2025-03-31").return.value).toBeNull();
    const query = { ...QUERY, includeHeldOut: true };
    const quarter = quarterOf(input, "2025-03-31", query);
    expect(quarter.return.value).not.toBeNull();
    expect(quarter).toMatchObject({ heldOut: true, inEstimate: false });
    const chain = analyse(input, query).chain("AAA")!;
    expect(chain.prices!.withheldAfter).toBeNull();
    expect(chain.row.estimate).toEqual(
      analyse(panel(), QUERY).chain("AAA")!.row.estimate,
    );
    expect(chain.provenance.limitations).toContain("held-out-opened");
  });

  it("also withholds the drift that runs into it, until it is opened", () => {
    const drift: AnalysisQuery = { ...QUERY, window: "drift" };
    // Reported on 30 October 2024: 60 trading days later it is 2025.
    const quarter = quarterOf(panel(), "2024-09-30", drift);
    expect(quarter).toMatchObject({
      heldOut: false,
      return: { value: null, own: null, to: null, reason: "held-out" },
    });
    expect(quarter.quarterReturn.value).not.toBeNull();
    const before = quarterOf(panel(), "2024-06-30", drift);
    expect(before.return.value).not.toBeNull();
    expect(before.return.to! < "2025-01-01").toBe(true);

    const opened = panel(["AAA"], { opened: new Set(["AAA"]) });
    expect(quarterOf(opened, "2024-09-30", drift).return.value).toBeNull();
    expect(
      quarterOf(opened, "2024-09-30", { ...drift, includeHeldOut: true }).return
        .to,
    ).toBe("2025-01-22");
    const example = panel(["AAA"], { synthetic: true });
    expect(quarterOf(example, "2024-09-30", drift).return.value).not.toBeNull();
  });

  it("leaves the last quarter before it its own report and run-up", () => {
    // Ends on 31 December 2024, reported on 30 January 2025.
    for (const window of ["announcement", "runup"] as const) {
      const quarter = quarterOf(panel(), "2024-12-31", { ...QUERY, window });
      expect(quarter.return.value).not.toBeNull();
      expect(quarter.return.to! > "2025-01-01").toBe(true);
    }
    expect(quarterOf(panel(), "2024-12-31").inEstimate).toBe(true);
    const { to } = quarterOf(panel(), "2024-12-31").quarterReturn;
    expect(to).toBe("2024-12-31");
  });

  it("withholds nothing where no prices were imported", () => {
    const quarter = quarterOf(
      panel(["AAA"], { prices: new Map() }),
      "2025-03-31",
    );
    expect(quarter.return.reason).toBe("no-prices");
  });

  it("does not apply to the example", () => {
    const input = panel(["AAA"], { synthetic: true });
    expect(quarterOf(input, "2025-03-31")).toMatchObject({ heldOut: false });
    expect(quarterOf(input, "2025-03-31").return.value).not.toBeNull();
  });
});

describe("chains side by side", () => {
  it("are set against their segment from three chains on", () => {
    const three = analyse(panel(["AAA", "BBB", "CCC"]), QUERY).overview();
    const at = (ticker: string): ChainQuarter =>
      three.quarters.find(
        (q) => q.ticker === ticker && q.periodEnd === "2024-03-31",
      )!;
    const changes = ["AAA", "BBB", "CCC"].map((t) => at(t).change.value!);
    const average = changes.reduce((a, b) => a + b) / 3;
    expect(at("CCC").segmentGap).toBeCloseTo(changes[2] - average);
    expect(at("CCC").segmentChains).toBe(3);
    expect(
      quarterOf(panel(["AAA", "BBB"]), "2024-03-31").segmentGap,
    ).toBeNull();
  });

  it("are listed by their latest report, those without one last by name", () => {
    const input = panel(["AAA", "BBB", "CCC"]);
    const filings = new Map(input.reference.filings);
    filings.set("AAA", []);
    const late = { accession: "x", acceptedAt: "2025-11-20T12:00:00Z" };
    filings.set("CCC", [
      ...reports(ENDS).filter((f) => f.accession !== "f-2025-09-30"),
      late,
    ]);
    const scenes = new Map(
      [...input.scenes].map(([id, list]) => [id, list.slice(0, -1)]),
    );
    const stores = [...input.stores, store(null, 1)];
    const { chains } = analyse(
      {
        ...input,
        stores,
        scenes,
        reference: { ...input.reference, filings },
      },
      QUERY,
    ).overview();
    expect(chains.map((c) => c.ticker)).toEqual(["CCC", "BBB", null, "AAA"]);
    expect(chains[2]).toMatchObject({ gap: "no-ticker", latest: null });
  });

  it("state what is missing", () => {
    const gap = (extra: Partial<AnalysisInput>): string | null =>
      analyse(panel(["AAA"], extra), QUERY).chain("AAA")!.row.gap;
    expect(gap({})).toBeNull();
    expect(gap({ prices: new Map() })).toBe("no-prices");
    expect(gap({ scenes: new Map() })).toBe("no-images");
    expect(gap({ stores: [store("AAA", 0, { lot: undefined })] })).toBe(
      "no-outlines",
    );
    const { firms, filings } = panel().reference;
    expect(gap({ reference: { firms, filings, periods: new Map() } })).toBe(
      "no-fiscal-calendar",
    );
    const noPrices = quarterOf(
      panel(["AAA"], { prices: new Map() }),
      "2024-03-31",
    );
    expect(noPrices.return).toMatchObject({ value: null, reason: "no-prices" });
  });

  it("without any image keep prices, reports and returns", () => {
    const input = panel(["AAA"], { scenes: new Map() });
    const chain = analyse(input, QUERY).chain("AAA")!;
    expect(chain.prices!.points.length).toBeGreaterThan(500);
    expect(chain.quarters.map((q) => q.periodEnd)).toEqual(ENDS.slice(1));
    const quarter = chain.quarters.find((q) => q.periodEnd === "2024-03-31")!;
    expect(quarter).toMatchObject({
      counted: 0,
      level: { status: "none" },
      change: { status: "none" },
      announcement: { dayZero: "2024-04-30" },
      leftOut: "no-pairs",
    });
    expect(quarter.return.value).not.toBeNull();
    expect(quarter.quarterReturn.value).not.toBeNull();
    expect(chain.row).toMatchObject({
      gap: "no-images",
      latest: { periodEnd: "2025-09-30" },
    });
    const detail = analyse(input, QUERY).quarter("AAA", "2024-03-31")!;
    expect(detail.stores).toEqual([]);
  });

  it("name a return without a market series as not adjusted", () => {
    const input = panel(["AAA"], { market: null });
    expect(quarterOf(input, "2024-03-31").return.marketAdjusted).toBe(false);
    const { row, provenance } = analyse(input, QUERY).chain("AAA")!;
    expect(row.estimate.marketAdjusted).toBe(false);
    expect(provenance.limitations).toContain("no-market-series");
  });

  it("say when closes are not adjusted, also those of the market", () => {
    const market = { ...prices("SPY", "market"), adjusted: false };
    expect(
      analyse(panel(["AAA"], { market }), QUERY).chain("AAA")!.provenance
        .limitations,
    ).toContain("dividends-not-included");
  });
});

describe("the points of an estimate", () => {
  it("are the same in the overview, the verdict, the pool and the rows", () => {
    // BBB has no prices before 2024, so 2023 has two chains to compare.
    const input = panel(["AAA", "BBB", "CCC"]);
    const late = prices("BBB", "chain");
    const from = late.dates.findIndex((d) => d > "2024-01-31");
    (input.prices as Map<string, StoredPrices>).set("BBB", {
      ...late,
      dates: late.dates.slice(from),
      closes: late.closes.slice(from),
    });
    const { chains, quarters, pooled } = analyse(input, QUERY).overview();
    for (const row of chains) {
      const own = quarters.filter((q) => q.ticker === row.ticker);
      const used = own.filter((q) => q.inEstimate).length;
      expect([row.quarters, row.estimate.n]).toEqual([used, used]);
    }
    expect(quarters.filter((q) => q.leftOut == null)).toHaveLength(pooled.n);
    const reasons = (ticker: string): Array<string | null> =>
      quarters
        .filter((q) => q.ticker === ticker && q.periodEnd >= "2023-12-31")
        .map((q) => q.leftOut);
    expect(reasons("AAA").slice(0, 6)).toEqual([
      "too-few-chains",
      ...[null, null, null, null],
      "held-out",
    ]);
    expect(reasons("BBB")[0]).toBe("no-return");
    const alone = quarters.find(
      (q) => q.ticker === "AAA" && q.periodEnd === "2023-12-31",
    );
    expect(alone!.inEstimate).toBe(true);
  });

  it("rest on named images, and some were known before the report", () => {
    const input = panel();
    const quarter = quarterOf(input, "2024-03-31");
    expect(quarter).toMatchObject({
      counted: 30,
      pairImages: {
        now: 30,
        yearEarlier: 30,
        from: addDays("2024-03-31", -40),
        to: addDays("2024-03-31", -40),
      },
    });
    // Without a partner a year earlier an image is in no pair.
    expect(quarterOf(input, "2022-06-30")).toMatchObject({
      counted: 30,
      pairImages: { now: 0, yearEarlier: 0, from: null, to: null },
    });
    const { row } = analyse(input, QUERY).chain("AAA")!;
    expect(row.quartersKnown).toBe(row.quarters);
    const unknown = new Map(
      [...input.scenes].map(([id, list]) => [
        id,
        list.map((s) => ({ ...s, image: { ...s.image, publishedAt: null } })),
      ]),
    );
    const late = analyse({ ...input, scenes: unknown }, QUERY).chain("AAA")!;
    expect(late.row.quarters).toBe(row.quarters);
    expect(late.row.quartersKnown).toBe(0);
    expect(late.provenance.publicationLagDays).toBeNull();
  });

  it("say what limits them, the first step first", () => {
    const limits = (
      extra: Partial<AnalysisInput>,
      query: AnalysisQuery = QUERY,
    ): string[] =>
      analyse(panel(["AAA"], extra), query).chain("AAA")!.row.limits;
    const bare = store("AAA", 0, { lot: undefined });
    const input = panel();
    const map = (
      change: (s: SeriesScene) => SeriesScene,
    ): Map<string, SeriesScene[]> =>
      new Map([...input.scenes].map(([id, list]) => [id, list.map(change)]));
    // The panel has 7 quarters in the sample, an estimate needs 12.
    expect(limits({})).toEqual(["too-few-pairs", "no-report"]);
    expect(limits({ stores: [bare], prices: new Map() })).toEqual([
      "no-outlines",
      "no-prices",
    ]);
    expect(limits({ scenes: new Map() })[0]).toBe("not-counted");
    expect(
      limits({ scenes: map((s) => ({ ...s, tileCoverage: 0.5 })) })[0],
    ).toBe("images-left-out");
    expect(limits({}, { ...QUERY, window: "drift" })).toEqual([]);
  });
});

describe("the fiscal-quarter window", () => {
  it("knows no images known in time and says so", () => {
    const query: AnalysisQuery = {
      ...QUERY,
      window: "quarter",
      knowledge: "known",
    };
    const chain = analyse(panel(), query).chain("AAA")!;
    expect(chain.provenance.knowledge).toBeNull();
    const quarter = chain.quarters.find((q) => q.periodEnd === "2024-03-31")!;
    expect(quarter.change.n).toBe(30);
    // Known before the report, whatever window is shown.
    expect(quarter.pairs).toEqual({ all: 30, known: 30 });
    expect(analyse(panel(), QUERY).chain("AAA")!.provenance.knowledge).toBe(
      "hindsight",
    );
  });
});

describe("an unconfirmed jump", () => {
  it("is counted by the quarters it leaves without a return", () => {
    const input = panel();
    const rowWith = (
      days: readonly string[],
      confirmed: readonly string[] = [],
    ): ChainRow => {
      const old = input.prices.get("AAA")!;
      const series = {
        ...old,
        closes: old.closes.map(
          (c, i) => c / 2 ** days.filter((d) => old.dates[i] >= d).length,
        ),
        confirmedJumps: new Set(confirmed),
      };
      return analyse(
        { ...input, prices: new Map([["AAA", series]]) },
        QUERY,
      ).chain("AAA")!.row;
    };
    const dayZero = (end: string): string =>
      quarterOf(input, end).announcement!.dayZero;
    const days = [dayZero("2023-12-31"), dayZero("2024-03-31")];
    expect(rowWith([]).jumpQuarters).toBe(0);
    expect(rowWith(days).jumpQuarters).toBe(2);
    expect(rowWith(days, days.slice(0, 1)).jumpQuarters).toBe(1);
    // A held-out quarter is not among them: its return is withheld anyway.
    expect(rowWith([dayZero("2025-03-31")]).jumpQuarters).toBe(0);
  });
});

describe("provenance", () => {
  it("states how long images took to be published", () => {
    const input = panel();
    expect(
      analyse(input, QUERY).chain("AAA")!.provenance.publicationLagDays,
    ).toBe(10);
    const quarter = analyse(input, QUERY).quarter("AAA", "2024-03-31")!;
    expect(
      quarter.stores.flatMap((s) => s.images.map((i) => i.knownBeforeReport)),
    ).toEqual(Array.from({ length: 60 }, () => true));
  });

  it("counts sources and every image left out by its first reason", () => {
    const input = panel();
    const scenes = new Map(input.scenes);
    const [a, b, ...rest] = scenes.get("AAA-0")!;
    scenes.set("AAA-0", [
      { ...a, tileCoverage: 0.5 },
      { ...b, image: { ...b.image, resolutionM: 0.6 } },
      ...rest,
      scene("2019-06-30", 10),
    ]);
    const stores = [
      ...input.stores,
      store("AAA", 90, { ownLot: false }),
      store("AAA", 91, { ownLot: undefined }),
      store("AAA", 92, {
        ownLot: undefined,
        lot: { ...store("AAA", 92).lot, mayBeShared: ["other-store"] },
      }),
      store("AAA", 93, {
        ownLot: undefined,
        lot: { ...store("AAA", 93).lot, source: "estimated", needsCheck: true },
      }),
    ];
    scenes.set("AAA-90", [scene("2024-03-31", 10)]);
    scenes.set("AAA-92", [scene("2024-03-31", 10), scene("2023-03-31", 10)]);
    scenes.set("AAA-93", [scene("2024-03-31", 10), scene("2023-03-31", 10)]);
    const { provenance, chains } = analyse(
      { ...input, stores, scenes },
      QUERY,
    ).overview();
    expect(provenance.excluded).toEqual({
      incomplete: 1,
      "too-coarse": 1,
      "outside-quarters": 1,
      "shared-lot": 1,
      "lot-unanswered": 2,
      "lot-estimated": 2,
    });
    expect(provenance.sources).toEqual([
      { label: "Vantor (Esri)", images: 30 * 15 - 2, pilotOnly: true },
    ]);
    expect(provenance).toMatchObject({
      synthetic: false,
      detector: DETECTOR,
      threshold: 0.3,
      sqmPerSpace: 30,
      resolutionFrom: 0.3,
      resolutionTo: 0.3,
    });
    expect(provenance.limitations).toEqual([
      "detector-not-validated-us-satellite",
      "esri-pilot-only",
      "own-lot-unconfirmed",
      "no-weekday-adjustment",
      "capture-hour-unknown",
      "specification-not-frozen",
    ]);
    expect(chains[0].stores).toEqual({
      total: 34,
      withOutline: 33,
      lotEstimated: 1,
      counted: 30,
      sharedLot: 1,
      lotUnanswered: 1,
      ownLotUnconfirmed: 1,
      outlineUnconfirmed: 0,
    });
  });
});

describe("the answers", () => {
  it("fit their schemas and are null for what does not exist", () => {
    const analysis = analyse(panel(["AAA", "BBB", "CCC"]), QUERY);
    AnalysisOverviewSchema.parse(analysis.overview());
    ChainAnalysisSchema.parse(analysis.chain("AAA"));
    QuarterAnalysisSchema.parse(analysis.quarter("AAA", "2024-03-31"));
    expect(analysis.chain("ZZZ")).toBeNull();
    expect(analysis.quarter("AAA", "2019-03-31")).toBeNull();
  });
});
