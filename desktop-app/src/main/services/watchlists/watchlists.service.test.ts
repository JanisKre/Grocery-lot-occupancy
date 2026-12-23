import { describe, expect, it, vi } from "vitest";
import { geometryAreaSqm } from "@shared/boundary-geometry-utils";
import {
  countedImage,
  lotAround,
  storeInput,
  testProfile,
} from "../profile.test-setup";

vi.mock("electron", () => ({
  app: { getPath: () => testProfile, getAppPath: () => process.cwd() },
  utilityProcess: {},
}));

import { WatchlistSchema } from "@shared/types";
import { listScenes } from "../../db/image-series.repo";
import { cacheSet } from "../core/cache.service";
import { importWatchlistFile, watchlistFile } from "./watchlist-file";
import {
  addStores,
  createExample,
  createWatchlist,
  deleteWatchlist,
  editableHead,
  listWatchlists,
  loadWatchlist,
  proposeOutline,
  removeStores,
  renameWatchlist,
  updateStore,
} from "./watchlists.service";

describe("watchlists", () => {
  it("creates, lists, renames and deletes one, adding repeats once", () => {
    const list = createWatchlist("Ohio", [
      storeInput(0),
      storeInput(1),
      storeInput(0),
    ]);
    expect(list.stores.map((s) => s.name)).toEqual(["Store 0", "Store 1"]);
    expect(WatchlistSchema.safeParse(list).success).toBe(true);
    expect(renameWatchlist(list.id, "Ohio 2")).toMatchObject({
      name: "Ohio 2",
      stores: 2,
    });
    expect(listWatchlists().map((w) => w.id)).toContain(list.id);
    deleteWatchlist(list.id);
    expect(loadWatchlist(list.id)).toBeNull();
    expect(() => renameWatchlist(list.id, "x")).toThrow(/^NOT_FOUND/);
  });

  it("adds and removes stores and says how many it had already", () => {
    const list = createWatchlist("Ohio", [storeInput(0)]);
    const { added, duplicates, merged } = addStores(list.id, [
      storeInput(0),
      storeInput(2),
    ]);
    expect(added.map((s) => s.name)).toEqual(["Store 2"]);
    expect(duplicates).toBe(1);
    expect(merged).toMatchObject([
      { index: 0, name: "Store 0", of: { name: "Store 0" } },
    ]);
    removeStores(list.id, [added[0].id]);
    expect(loadWatchlist(list.id)?.stores).toHaveLength(1);
  });

  it("has one synthetic example, which cannot be changed", () => {
    const first = createExample();
    expect(createExample().id).toBe(first.id);
    expect(first.synthetic).toBe(true);
    expect(first.stores.length).toBeGreaterThan(100);
    expect(first.stores.every((s) => s.source === "synthetic")).toBe(true);
    for (const change of [
      () => addStores(first.id, [storeInput(0)]),
      () => removeStores(first.id, [first.stores[0].id]),
      () => editableHead(first.id),
      () =>
        updateStore(
          { watchlistId: first.id, storeId: first.stores[0].id },
          { name: "x" },
        ),
    ])
      expect(change).toThrow(/^SYNTHETIC_READONLY/);
  });
});

describe("changing a store", () => {
  const setUp = (): Parameters<typeof updateStore>[0] => {
    const list = createWatchlist("Ohio", [storeInput(0)]);
    return { watchlistId: list.id, storeId: list.stores[0].id };
  };

  it("computes area, date and source of a drawn outline itself", () => {
    const ref = setUp();
    const { lot } = updateStore(ref, { lot: { polygon: lotAround(40, -83) } });
    expect(lot).toMatchObject({ source: "manual", needsCheck: false });
    expect(lot!.areaSqm).toBeGreaterThan(9_000);
    expect(lot!.areaSqm).toBeLessThan(10_000);
    expect(updateStore(ref, { lot: null }).lot).toBeUndefined();
  });

  it("counts the spaces the map shows in a drawn outline", () => {
    const ref = setUp();
    const { lat, lon } = storeInput(0);
    const at: [number, number] = [lon, lat];
    cacheSet(
      `osm-areas:v3:${lat.toFixed(5)},${lon.toFixed(5)}`,
      {
        parking: [],
        buildings: [],
        shops: [],
        spaces: [{ at, count: 300 }],
        retrievedOn: "2026-12-22",
      },
      60_000,
    );
    const { lot } = updateStore(ref, { lot: { polygon: lotAround(lat, lon) } });
    expect(lot!.mappedSpaces).toEqual([
      { origin: "counted", spaces: 300, date: "2026-12-22" },
    ]);
  });

  it("refuses an outline that crosses itself", () => {
    const [[a, b, c, d]] = lotAround(40, -83).coordinates;
    expect(() =>
      updateStore(setUp(), {
        lot: { polygon: { type: "Polygon", coordinates: [[a, c, b, d, a]] } },
      }),
    ).toThrow(/^OUTLINE_INVALID/);
  });

  it("clears with null, keeps what is absent", () => {
    const ref = setUp();
    updateStore(ref, { notes: "n", ownLot: false });
    expect(updateStore(ref, { ownLot: null })).toMatchObject({ notes: "n" });
    expect(updateStore(ref, { notes: null }).notes).toBeUndefined();
  });

  it("links a store to the share its chain or brand stands for", () => {
    const added = (change: Parameters<typeof storeInput>[1]): string | null =>
      createWatchlist("w", [storeInput(0, { ticker: null, ...change })])
        .stores[0].ticker;
    expect(added({ chain: "costco", name: "By hand" })).toBe("COST");
    expect(added({ chain: "Own", name: "x", banner: "Ralphs" })).toBe("KR");
    expect(added({ chain: "Corner Shop", name: "Corner Shop" })).toBeNull();
    // What is stated is kept.
    expect(added({ chain: "Costco", ticker: "XYZ" })).toBe("XYZ");
    const { id } = createWatchlist("w", []);
    const later = storeInput(3, { ticker: null, chain: "Walmart" });
    expect(addStores(id, [later]).added[0].ticker).toBe("WMT");
  });

  it("takes a proposed outline until a person confirmed one", () => {
    const ref = setUp();
    const outline = {
      polygon: lotAround(40, -83),
      areaSqm: 9_400,
      source: "osm" as const,
      date: "2026-12-22",
      needsCheck: true,
      mayBeShared: ["too-large" as const],
    };
    expect(proposeOutline(ref, outline)?.lot).toEqual(outline);
    const { lot } = updateStore(ref, { lotConfirmed: true });
    expect(lot?.needsCheck).toBe(false);
    // Whether the lot is the store's own is another question.
    expect(lot?.mayBeShared).toEqual(["too-large"]);
    expect(proposeOutline(ref, outline)).toBeNull();
    const drawn = updateStore(ref, { lot: { polygon: lotAround(40, -83) } });
    expect(drawn.lot?.mayBeShared).toBeUndefined();
  });

  it("takes a changed shape for an estimated area, never the area as it stands", () => {
    const ref = setUp();
    const estimated = {
      polygon: lotAround(40, -83),
      areaSqm: 9_400,
      source: "estimated" as const,
      detail: "tiles" as const,
      date: "2020-01-01",
      needsCheck: true,
      mayBeShared: ["other-buildings" as const],
    };
    const mapped = { ...estimated, source: "osm" as const };
    proposeOutline(ref, estimated);
    // Anything mapped is better, and is not given up for an estimate.
    expect(proposeOutline(ref, mapped)?.lot).toEqual(mapped);
    const { detail: _, ...full } = estimated;
    expect(proposeOutline(ref, full)).toBeNull();

    updateStore(ref, { lot: null });
    // Its area is computed, as the job does.
    const { polygon } = estimated;
    const areaSqm = geometryAreaSqm(polygon);
    proposeOutline(ref, { ...estimated, areaSqm });
    const [ring] = polygon.coordinates;
    const turned = [...ring.slice(1), ring[1]];
    for (const patch of [
      { lotConfirmed: true as const },
      { lot: { polygon } },
      { lot: { polygon: { ...polygon, coordinates: [turned] } } },
      { boundaryPeriods: [{ polygon, until: "2020-01-01" }] },
    ])
      expect(() => updateStore(ref, patch)).toThrow(/^LOT_NOT_DRAWN/);
    expect(updateStore(ref, { notes: "x" }).lot?.source).toBe("estimated");

    const smaller = lotAround(40, -83, 0.0003);
    const { lot } = updateStore(ref, { lot: { polygon: smaller } });
    expect(lot).toMatchObject({ source: "manual", needsCheck: false });
    expect(lot).not.toHaveProperty("mayBeShared");
    expect(lot).not.toHaveProperty("detail");
    expect(proposeOutline(ref, mapped)).toBeNull();
  });

  it("drops the images and an unconfirmed outline when the store moves", () => {
    const ref = setUp();
    countedImage(ref, { lat: 40, lon: -83 }, "2024-04-10", 3);
    updateStore(ref, { lat: 40.00001 });
    expect(listScenes(ref)).toHaveLength(1);
    updateStore(ref, { lat: 40.01 });
    expect(listScenes(ref)).toHaveLength(0);
  });
});

describe("the watchlist file", () => {
  it("brings the stores back as a new watchlist", () => {
    const list = createWatchlist("Ohio", [storeInput(0), storeInput(1)]);
    updateStore(
      { watchlistId: list.id, storeId: list.stores[0].id },
      { lot: { polygon: lotAround(40, -83) } },
    );
    const copy = importWatchlistFile(watchlistFile(loadWatchlist(list.id)!));
    expect(copy.id).not.toBe(list.id);
    expect(copy.name).toBe("Ohio");
    expect(copy.stores[0].lot?.source).toBe("manual");
    expect(copy.stores[0].id).not.toBe(list.stores[0].id);
  });

  it("refuses other files and synthetic stores", () => {
    const real = createWatchlist("Ohio", [storeInput(0)]);
    const synthetic = watchlistFile({
      ...real,
      stores: [createExample().stores[0]],
    });
    for (const text of ["no json", "{}", synthetic])
      expect(() => importWatchlistFile(text)).toThrow(
        /^WATCHLIST_FILE_INVALID/,
      );
  });
});
