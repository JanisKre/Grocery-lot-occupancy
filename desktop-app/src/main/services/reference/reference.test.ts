import { describe, expect, it, vi } from "vitest";
import {
  CatalogueSampleSchema,
  CatalogueSchema,
  STUDY_SEED,
} from "@shared/types";
import { dedupeStores } from "@shared/dedupe";
import { drawSizes } from "@shared/catalogue-draw";
import {
  firmByBanner,
  otherStoresNear,
  readCatalogue,
  sampleCatalogue,
} from "./catalogue";
import { firmByName, firms, referenceData } from "./firms";

vi.mock("electron", () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd() },
}));

describe("bundled data", () => {
  it("lists every firm of the study with its stores", () => {
    const catalogue = CatalogueSchema.parse(readCatalogue());
    expect(catalogue.chains).toHaveLength(38);
    expect(catalogue.chains.reduce((s, c) => s + c.stores, 0)).toBe(93_461);
    const kroger = catalogue.chains.find((c) => c.ticker === "KR")!;
    expect(kroger).toMatchObject({ grocery: true, delistedIn: null });
    expect(
      Object.values(kroger.states).reduce((s, n) => s + n, 0) +
        kroger.withoutState,
    ).toBe(kroger.stores);
    expect(catalogue.chains.find((c) => c.ticker === "BIG")!.delistedIn).toBe(
      2024,
    );
  });

  it("adds the stores OpenStreetMap lacks, without an object of its own", () => {
    const { stores } = sampleCatalogue({
      tickers: ["DG"],
      perChain: null,
      states: ["AL"],
      seed: STUDY_SEED,
    });
    const added = stores.filter((s) => !s.osm);
    expect(added.length).toBeGreaterThan(300);
    expect(added.length).toBeLessThan(stores.length);
    expect(added[0]).toMatchObject({
      banner: "Dollar General",
      source: "catalogue",
      retrievedOn: "2026-12-05",
    });
  });

  it("knows firms by name and by the brand on the building", () => {
    expect(firmByName("kohls")?.ticker).toBe("KSS");
    expect(firmByBanner("Ralphs")?.ticker).toBe("KR");
    expect(firmByName("Nobody")).toBeNull();
  });

  it("has fiscal quarters and reports for every firm, in order", () => {
    const { periods, filings } = referenceData();
    for (const { ticker } of firms()) {
      const ends = periods.get(ticker) ?? [];
      expect(ends.length, ticker).toBeGreaterThan(0);
      expect(ends).toEqual([...new Set(ends)].sort());
      expect(filings.get(ticker)?.length, ticker).toBeGreaterThan(0);
    }
  });
});

describe("catalogue sample", () => {
  const draw = (
    perChain: number | null,
    states: string[] | null = null,
    tickers = ["KR", "ACI"],
  ): ReturnType<typeof sampleCatalogue> =>
    sampleCatalogue({ tickers, perChain, states, seed: STUDY_SEED });

  it("draws the same stores again, and a larger draw contains them", () => {
    const ten = CatalogueSampleSchema.parse(draw(10));
    expect(draw(10)).toEqual(ten);
    expect(ten.chains.map((c) => c.drawn)).toEqual([10, 10]);
    const twenty = new Set(draw(20).stores.map((s) => s.osm));
    expect(ten.stores.every((s) => twenty.has(s.osm))).toBe(true);
  });

  it("keeps to the states asked for", () => {
    const ohio = draw(null, ["OH"], ["KR"]);
    expect(ohio.stores.every((s) => s.state === "OH")).toBe(true);
    expect(ohio.chains[0].drawn).toBe(ohio.chains[0].matching);
    expect(ohio.truncated).toBe(false);
  });

  it("takes the same number of every chain when there is no room", () => {
    const tickers = ["WMT", "KR", "COST", "TGT", "ACI", "DG", "NGVC"];
    const cut = CatalogueSampleSchema.parse(draw(null, null, tickers));
    expect(cut.stores).toHaveLength(10_000);
    expect(cut.truncated).toBe(true);
    const asked = cut.chains.reduce((s, c) => s + c.requested, 0);
    expect(asked).toBeGreaterThan(20_000);
    const most = Math.max(...cut.chains.map((c) => c.drawn));
    for (const { ticker, requested, drawn } of cut.chains) {
      // A small chain comes whole.
      expect(drawn).toBeGreaterThanOrEqual(Math.min(requested, most - 1));
      expect(cut.stores.filter((s) => s.ticker === ticker)).toHaveLength(drawn);
    }
    // The part taken is the start of the chain's own random order.
    const alone = new Set(draw(null, null, ["DG"]).stores.map((s) => s.osm));
    const few = draw(100, null, ["DG"]).stores.map((s) => s.osm);
    const taken = new Set(cut.stores.map((s) => s.osm));
    expect(few.every((osm) => alone.has(osm) && taken.has(osm))).toBe(true);
  });

  it("lists only stores a watchlist takes", () => {
    for (const { ticker, stores } of readCatalogue().chains) {
      const all = CatalogueSampleSchema.parse(draw(null, null, [ticker]));
      expect(all.stores).toHaveLength(Math.min(stores, 10_000));
    }
  });

  it("keeps to the room a watchlist has left", () => {
    const { stores, chains, truncated } = sampleCatalogue({
      tickers: ["WMT", "KR"],
      perChain: 100,
      states: null,
      seed: STUDY_SEED,
      room: 50,
    });
    expect(stores).toHaveLength(50);
    expect(chains.map((c) => c.drawn)).toEqual([25, 25]);
    expect(truncated).toBe(true);
  });
});

describe("other stores near by", () => {
  it("are those of every chain, without the store itself", () => {
    // A Ross and a T.J. Maxx of the list next to each other.
    const { stores } = sampleCatalogue({
      tickers: ["TJX", "ROST"],
      perChain: null,
      states: ["OH"],
      seed: STUDY_SEED,
    });
    const has = (s: (typeof stores)[number], m: number): number =>
      otherStoresNear(s, m).length;
    const beside = stores.find((s) => has(s, 60) > 0)!;
    expect(has(beside, 1_000)).toBeGreaterThanOrEqual(has(beside, 60));
    expect(otherStoresNear(beside, 60)).not.toContainEqual([
      beside.lon,
      beside.lat,
    ]);
    // The same store from a file, some metres off and without a number.
    const { name, chain, state, lat, lon } = beside;
    const imported = { name, chain, state, lat: lat + 0.0001, lon };
    expect(has(beside, 60)).toBe(otherStoresNear(imported, 60).length);
  });
});

describe("the whole catalogue", () => {
  const stores = sampleCatalogue({
    tickers: firms().map((f) => f.ticker),
    perChain: null,
    states: null,
    seed: STUDY_SEED,
    room: 100_000,
  }).stores;

  it("loses no store when it is added", () => {
    expect(stores).toHaveLength(93_461);
    expect(dedupeStores([], stores).duplicates).toEqual([]);
  });

  it("loses next to none as a file without OpenStreetMap numbers", () => {
    const rows = stores.map(({ name, chain, state, lat, lon }) => ({
      name,
      chain,
      state,
      lat,
      lon,
    }));
    const { duplicates } = dedupeStores([], rows);
    // The same brand twice within 150 m: mostly one store mapped twice. Some
    // are a store in the building of another chain that has left it, where
    // OpenStreetMap has the new name but still the old brand.
    expect(duplicates.length).toBeLessThan(45);
    const added = (row: unknown): boolean =>
      !stores[rows.indexOf(row as (typeof rows)[number])].osm;
    for (const { row, of } of duplicates)
      if (row.chain !== of.chain) expect(added(row) !== added(of)).toBe(true);
  });
});

describe("dividing the room", () => {
  it("takes everything when it fits", () => {
    expect(drawSizes([3, 0, 7], 10)).toEqual([3, 0, 7]);
  });

  it("gives every chain the same, up to its size, and fills the room", () => {
    expect(drawSizes([1000, 1000, 2, 0], 100)).toEqual([49, 49, 2, 0]);
    expect(drawSizes([1000, 900, 40, 146], 300)).toEqual([87, 87, 40, 86]);
    expect(drawSizes([30, 4000, 30, 50], 1_000)).toEqual([30, 890, 30, 50]);
    expect(drawSizes([5, 9, 7], 2)).toEqual([0, 1, 1]);
    expect(drawSizes([5, 9], 0)).toEqual([0, 0]);
  });
});
