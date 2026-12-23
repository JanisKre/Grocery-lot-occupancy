import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  countedImage,
  lotAround,
  storeInput,
  TEST_MODEL,
  testProfile,
} from "../profile.test-setup";

vi.mock("electron", () => ({
  app: {
    getPath: () => testProfile,
    getAppPath: () => process.cwd(),
    getVersion: () => "9.9.9",
    getLocale: () => "en",
    isPackaged: false,
  },
  utilityProcess: {},
}));
vi.mock("../imagery/detection.service", () => ({
  activeModelId: () => TEST_MODEL,
  isCustomDetector: () => false,
  sweepVehicles: vi.fn(),
}));

import {
  AnalysisOverviewSchema,
  ChainAnalysisSchema,
  QuarterAnalysisSchema,
  StoreOccupancySchema,
  type AnalysisQuery,
  type ChainQuarter,
} from "@shared/types";
import { closeDb, databasePath } from "../../db/database";
import { savePriceSeries } from "../../db/prices.repo";
import { reviewScene } from "../image-series";
import {
  createExample,
  createWatchlist,
  deleteWatchlist,
  loadWatchlist,
  updateStore,
} from "../watchlists/watchlists.service";
import {
  SPECIFICATION,
  analysed,
  analysisChain,
  analysisOverview,
  analysisQuarter,
  occupancyOfStores,
  openHeldOut,
  pickAnnouncement,
  studyStatus,
} from "./analysis.service";

/** Kroger's fiscal quarters around two images; the prices are invented. */
const PAST = "2024-05-25";
const HELD_OUT = "2025-05-24";

function query(
  watchlistId: string,
  change: Partial<AnalysisQuery> = {},
): AnalysisQuery {
  return {
    watchlistId,
    window: "announcement",
    knowledge: "hindsight",
    includeHeldOut: false,
    ...change,
  };
}

function inventedPrices(symbol: string, role: "chain" | "market"): void {
  const points: Array<[string, number]> = [];
  for (
    let at = Date.parse("2024-01-02");
    at < Date.parse("2025-12-01");
    at += 86_400_000
  ) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0)
      points.push([day.toISOString().slice(0, 10), 100]);
  }
  savePriceSeries(
    {
      symbol,
      role,
      source: "file",
      sourceName: "invented.csv",
      retrievedAt: "2026-12-01T00:00:00.000Z",
      hash: "0".repeat(64),
      adjusted: true,
      jumps: [],
      days: points.length,
      from: points[0][0],
      to: points[points.length - 1][0],
    },
    points,
  );
}

function watchlist(): string {
  const { id, stores } = createWatchlist("Ohio", [storeInput(0)]);
  const [{ id: storeId, lat, lon }] = stores;
  const ref = { watchlistId: id, storeId };
  updateStore(ref, { lot: { polygon: lotAround(lat, lon) }, ownLot: true });
  countedImage(ref, { lat, lon }, "2024-04-10", 60);
  countedImage(ref, { lat, lon }, "2025-04-10", 90);
  return id;
}

const quarterOf = (
  quarters: readonly ChainQuarter[],
  end: string,
): ChainQuarter => quarters.find((q) => q.periodEnd === end)!;

/** A new database each time: the study's record cannot be emptied. */
beforeEach(() => {
  closeDb();
  for (const suffix of ["", "-wal", "-shm"])
    rmSync(databasePath() + suffix, { force: true });
});

describe("the specification's version", () => {
  it("is the one research/SPECIFICATION.md states", () => {
    const text = readFileSync(
      resolve(__dirname, "../../../../../research/SPECIFICATION.md"),
      "utf8",
    );
    expect(text).toContain(`**Status: ${SPECIFICATION.version}, not frozen.**`);
    expect(SPECIFICATION.frozen).toBe(false);
  });
});

describe("the analysis of a watchlist", () => {
  it("does not count a meadow as an empty lot until someone confirms it", async () => {
    const id = watchlist();
    const [{ id: storeId, lat, lon }] = loadWatchlist(id)!.stores;
    const ref = { watchlistId: id, storeId };
    const key = countedImage(ref, { lat, lon }, "2022-04-10", 0);
    const usable = async (): Promise<number> =>
      (await occupancyOfStores(id))[0].usable;
    const leftOut = async (): Promise<unknown> =>
      (await analysisOverview(query(id))).provenance.excluded;
    expect(await usable()).toBe(2);
    expect(await leftOut()).toEqual({ "store-maybe-absent": 1 });
    reviewScene(id, storeId, key, { storePresent: true });
    expect(await usable()).toBe(3);
    reviewScene(id, storeId, key, { excluded: "not-open-yet" });
    expect(await leftOut()).toEqual({ "excluded-by-user": 1 });
  });

  it("says of a store without a share that it is counted", async () => {
    const { id, stores } = createWatchlist("Own", [
      storeInput(0, { ticker: null, chain: "Corner Shop" }),
    ]);
    const [{ id: storeId, lat, lon }] = stores;
    const ref = { watchlistId: id, storeId };
    updateStore(ref, { lot: { polygon: lotAround(lat, lon) } });
    countedImage(ref, { lat, lon }, "2024-04-10", 60);
    const { chains, provenance } = await analysisOverview(query(id));
    expect(chains[0]).toMatchObject({
      gap: "no-ticker",
      stores: { counted: 1 },
    });
    expect(provenance.excluded).toEqual({ "no-quarters": 1 });
    expect((await occupancyOfStores(id))[0]).toMatchObject({
      usable: 0,
      leftOut: "no-quarters",
      fillImages: 1,
    });
  });

  it("counts cars against the lot's capacity", async () => {
    const [store] = await occupancyOfStores(watchlist());
    expect(StoreOccupancySchema.safeParse(store).success).toBe(true);
    expect(store).toMatchObject({ images: 2, usable: 2 });
    expect(store.latest).toMatchObject({ capturedAt: "2025-04-10", count: 90 });
    // 9,460 m² at 30 m² per space: about 315 spaces.
    expect(store.capacity).toBeGreaterThan(300);
    expect(store.capacity).toBeLessThan(330);
  });

  it("calls the same images used per store and per chain", async () => {
    const id = watchlist();
    const [{ id: storeId, lat, lon }] = loadWatchlist(id)!.stores;
    // Before the first fiscal quarter on record.
    countedImage({ watchlistId: id, storeId }, { lat, lon }, "2009-04-10", 9);
    const [store] = await occupancyOfStores(id);
    expect(store).toMatchObject({ images: 3, usable: 2 });
    const { provenance } = await analysisOverview(query(id));
    expect(provenance.sources[0].images).toBe(2);
    expect(provenance.excluded).toEqual({ "outside-quarters": 1 });
  });

  it("has no store to show of a watchlist deleted meanwhile", async () => {
    const id = watchlist();
    deleteWatchlist(id);
    expect(await occupancyOfStores(id)).toEqual([]);
  });

  it("records the first time a chain's fill stands next to its return", async () => {
    const id = watchlist();
    await analysisOverview(query(id));
    expect(studyStatus().events).toEqual([]); // no prices yet

    inventedPrices("KR", "chain");
    inventedPrices("SPY", "market");
    const overview = await analysisOverview(query(id));
    expect(AnalysisOverviewSchema.safeParse(overview).success).toBe(true);
    expect(quarterOf(overview.quarters, PAST).return.value).toBeCloseTo(0);
    expect(studyStatus().events).toMatchObject([
      { kind: "first-pairing", tickers: ["KR"], appVersion: "9.9.9" },
    ]);
    await analysisOverview(query(id));
    expect(studyStatus().events).toHaveLength(1);
  });

  it("is computed once for a page, and again after any change", async () => {
    const id = watchlist();
    await occupancyOfStores(id); // derives and stores the counts
    const first = analysed(query(id));
    expect(analysed(query(id))).toBe(first);
    expect(analysed(query(id, { knowledge: "known" }))).not.toBe(first);
    const { analysis } = await first;
    const [store] = loadWatchlist(id)!.stores;
    countedImage(
      { watchlistId: id, storeId: store.id },
      store,
      "2024-04-11",
      3,
    );
    const again = (await analysed(query(id))).analysis;
    const counted = (a: typeof again): number =>
      quarterOf(a.overview().quarters, PAST).counted;
    expect([counted(analysis), counted(again)]).toEqual([1, 2]);
    await expect(analysed(query("gone"))).rejects.toThrow(/^NOT_FOUND/);
  });

  it("records nothing while only prices are looked at", async () => {
    const { id } = createWatchlist("Ohio", [storeInput(0)]);
    inventedPrices("KR", "chain");
    const chain = (await analysisChain(query(id), "KR"))!;
    expect(chain.quarters.some((q) => q.quarterReturn.value != null)).toBe(
      true,
    );
    expect(chain.row).toMatchObject({ gap: "no-outlines" });
    expect(studyStatus().events).toEqual([]);
  });

  it("withholds the held-out returns until they are opened, for good", async () => {
    const id = watchlist();
    inventedPrices("KR", "chain");
    inventedPrices("SPY", "market");
    const asked = query(id, { includeHeldOut: true });
    const before = quarterOf(
      (await analysisOverview(asked)).quarters,
      HELD_OUT,
    );
    expect(before.heldOut).toBe(true);
    expect(before.return.value).toBeNull();

    expect(openHeldOut(["KR"]).opened).toEqual(["KR"]);
    openHeldOut(["KR"]);
    expect(
      studyStatus().events.filter((e) => e.kind === "held-out-opened"),
    ).toHaveLength(1);
    const after = quarterOf((await analysisOverview(asked)).quarters, HELD_OUT);
    expect(after.return.value).toBeCloseTo(0);
    expect(after.inEstimate).toBe(false);
    // Only on request, also after opening.
    expect(
      quarterOf((await analysisOverview(query(id))).quarters, HELD_OUT).return
        .value,
    ).toBeNull();
  });

  it("answers null for a chain or quarter it does not have", async () => {
    const id = watchlist();
    expect(await analysisChain(query(id), "WMT")).toBeNull();
    expect(await analysisQuarter(query(id), "KR", "2019-05-26")).toBeNull();
    const chain = await analysisChain(query(id), "KR");
    expect(ChainAnalysisSchema.safeParse(chain).success).toBe(true);
    const quarter = await analysisQuarter(query(id), "KR", PAST);
    expect(QuarterAnalysisSchema.safeParse(quarter).success).toBe(true);
  });

  it("takes only reports the chain filed", () => {
    expect(() => pickAnnouncement("KR", PAST, "nope")).toThrow(/^NOT_FOUND/);
    pickAnnouncement("KR", PAST, "0001104659-24-073155");
    pickAnnouncement("KR", PAST, null);
  });
});

describe("the synthetic example", () => {
  it("is analysed in full and leaves no trace in the study's record", async () => {
    const { id } = createExample();
    const overview = await analysisOverview(query(id));
    expect(AnalysisOverviewSchema.safeParse(overview).success).toBe(true);
    expect(overview.provenance.synthetic).toBe(true);
    expect(overview.quarters.some((q) => q.return.value != null)).toBe(true);
    expect(studyStatus().events).toEqual([]);
  });
});
