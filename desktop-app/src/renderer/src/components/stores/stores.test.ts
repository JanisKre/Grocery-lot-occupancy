import { describe, expect, it } from "vitest";
import type { CatalogueChain, ImportRow } from "@shared/types";
import { exampleInput } from "@renderer/test/exampleApi";
import { matchingStores } from "./AddChains";
import { rowToStore } from "./AddFromFile";
import { openingScene, seriesPoints } from "./StoreSeriesChart";

describe("matchingStores", () => {
  const chain = {
    stores: 10,
    states: { OH: 4, TX: 3 },
    withoutState: 3,
  } as unknown as CatalogueChain;

  it("counts all stores, or those of the chosen states", () => {
    expect(matchingStores(chain, new Set())).toBe(10);
    expect(matchingStores(chain, new Set(["OH", "CA"]))).toBe(4);
  });
});

describe("rowToStore", () => {
  it("takes the row over without its place in the file", () => {
    const row = {
      row: 7,
      name: "Store 1",
      chain: "Chain",
      lat: null,
      lon: null,
    } as unknown as ImportRow;
    expect(rowToStore(row, { lat: 40, lon: -83 })).toEqual({
      name: "Store 1",
      chain: "Chain",
      lat: 40,
      lon: -83,
      source: "import",
    });
  });
});

describe("seriesPoints", () => {
  const { stores, scenes } = exampleInput();
  const store = stores[0];
  const all = seriesPoints({ scenes: scenes.get(store.id)! }, store);

  it("orders by date and turns counts into percent of the capacity", () => {
    const dates = all.map((p) => p.scene.image.capturedAt ?? "");
    expect(dates).toEqual([...dates].sort());
    const point = all.find((p) => p.fill != null)!;
    const capacity = point.scene.outline!.areaSqm! / 30;
    expect(point.fill).toBeCloseTo((100 * point.count!) / capacity);
    expect(point.band!.low).toBeLessThanOrEqual(point.fill!);
    expect(point.band!.high).toBeGreaterThanOrEqual(point.fill!);
  });

  it("names why an image is left out, and why the whole store is", () => {
    const [scene] = scenes.get(store.id)!;
    const coarse = { ...scene, image: { ...scene.image, resolutionM: 0.5 } };
    expect(
      seriesPoints({ scenes: [coarse] }, store)[0].excluded,
    ).not.toBeNull();
    const later = seriesPoints(
      { scenes: [scene], quarterEnds: ["2099-01-31", "2099-04-30"] },
      store,
    );
    expect(later[0].excluded).toBe("outside-quarters");
    const shared = seriesPoints(
      { scenes: scenes.get(store.id)! },
      {
        ...store,
        ownLot: false,
      },
    );
    expect(new Set(shared.map((p) => p.excluded))).toEqual(
      new Set(["shared-lot"]),
    );
    // Its own fill stays.
    expect(shared.map((p) => p.ownExcluded)).toEqual(
      all.map((p) => p.excluded),
    );
  });
});

describe("openingScene", () => {
  const { stores, scenes } = exampleInput();
  const store = stores[0];
  const used = seriesPoints({ scenes: scenes.get(store.id)! }, store)
    .filter((p) => !p.excluded)
    .map((p) => p.scene);
  const coarse = (day: string): (typeof used)[number] => ({
    ...used[0],
    key: day,
    image: { ...used[0].image, capturedAt: day, resolutionM: 0.5 },
  });

  it("is the newest image in use, not a newer one that is left out", () => {
    const newer = coarse("2099-01-01");
    expect(openingScene({ scenes: [newer, ...used] }, store)).toBe(used.at(-1));
  });

  it("is the newest counted image when none is in use", () => {
    const [old, newer] = [coarse("2020-01-01"), coarse("2021-01-01")];
    expect(openingScene({ scenes: [newer, old] }, store)).toBe(newer);
    expect(openingScene({ scenes: [] }, store)).toBeUndefined();
  });
});
