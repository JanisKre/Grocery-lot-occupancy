import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getAppPath: () => process.cwd(), isPackaged: false },
}));
vi.mock("../../db/watchlists.repo", () => ({
  putStores: vi.fn(),
  readStore: vi.fn(),
  storesNear: () => [],
}));

import { METRES_PER_DEGREE, metresPerDegreeLon } from "@shared/geo";
import type { Polygon, Store } from "@shared/types";
import { sampleCatalogue } from "../reference/catalogue";
import { lotsOfStore } from "./lots.service";

describe("lotsOfStore", () => {
  it("flags a lot at which the bundled list has another chain's store", () => {
    const { stores } = sampleCatalogue({
      tickers: ["WMT"],
      seed: 1,
      perChain: 1,
      states: null,
    });
    const other = stores[0];
    // An invented store of another chain, 100 m south of the listed one.
    const store = {
      name: "Test store",
      chain: "Test chain",
      ticker: null,
      source: "manual",
      id: "s1",
      lat: other.lat - 100 / METRES_PER_DEGREE,
      lon: other.lon,
    } as Store;
    const box = (s: number, n: number): Polygon => {
      const x = 40 / metresPerDegreeLon(store.lat);
      const [south, north] = [s, n].map(
        (y) => store.lat + y / METRES_PER_DEGREE,
      );
      const [w, e] = [store.lon - x, store.lon + x];
      return {
        type: "Polygon",
        coordinates: [
          [
            [w, south],
            [e, south],
            [e, north],
            [w, north],
            [w, south],
          ],
        ],
      };
    };
    const signs = (north: number): string[] =>
      lotsOfStore("w1", store, {
        parking: [{ osm: "way/2", tags: {}, geometry: box(25, north) }],
        buildings: [
          {
            osm: "way/1",
            tags: { building: "retail" },
            geometry: box(-20, 20),
          },
        ],
        shops: [],
        retrievedOn: "2026-12-23",
      }).mayBeShared;
    expect(signs(95)).toContain("other-store");
    expect(signs(60)).not.toContain("other-store");
  });
});
