import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  fetchOverpass: vi.fn(),
  tiles: vi.fn(),
}));
vi.mock("../core/cache.service", () => ({
  cacheGet: (key: string) => mocks.cache.get(key) ?? null,
  cacheSet: (key: string, value: unknown) => mocks.cache.set(key, value),
  TTL: { osmVector: 1 },
}));
vi.mock("./overpass-client", () => ({ fetchOverpass: mocks.fetchOverpass }));
vi.mock("./vector-tiles", () => ({ tileSurroundings: mocks.tiles }));

import {
  assembleRings,
  osmSurroundings,
  parseSurroundings,
  resetOverpassPause,
  surroundingsQuery,
  type OverpassElement,
} from "./osm-areas";

const points = (
  ...pairs: Array<[number, number]>
): Array<{ lon: number; lat: number }> =>
  pairs.map(([lon, lat]) => ({ lon, lat }));
const square = points([0, 0], [4, 0], [4, 4], [0, 4], [0, 0]);

beforeEach(() => {
  mocks.cache.clear();
  mocks.fetchOverpass.mockReset();
  mocks.tiles.mockReset();
  resetOverpassPause();
});

describe("parseSurroundings", () => {
  it("sorts closed ways into parking areas and buildings", () => {
    const elements: OverpassElement[] = [
      { type: "way", id: 1, tags: { amenity: "parking" }, geometry: square },
      { type: "way", id: 2, tags: { building: "retail" }, geometry: square },
      { type: "way", id: 3, tags: { building: "no" }, geometry: square },
      {
        type: "way",
        id: 4,
        tags: { amenity: "parking", building: "parking" },
        geometry: square,
      },
      {
        type: "way",
        id: 5,
        tags: { amenity: "parking" },
        geometry: square.slice(0, 3),
      },
    ];
    const found = parseSurroundings(elements, "2026-12-22");
    expect(found.parking.map((p) => p.osm)).toEqual(["way/1"]);
    expect(found.buildings.map((b) => b.osm)).toEqual(["way/2", "way/4"]);
  });

  it("lists the shops as places, but no empty unit", () => {
    const node = (id: number, shop: string): OverpassElement => ({
      type: "node",
      id,
      tags: { shop },
      lat: 1,
      lon: 2,
    });
    const found = parseSurroundings(
      [
        node(1, "bakery"),
        node(2, "vacant"),
        {
          type: "way",
          id: 3,
          tags: { building: "retail", shop: "supermarket" },
          geometry: square,
        },
      ],
      "2026-12-22",
    );
    expect(found.shops).toEqual([
      [2, 1],
      [2, expect.closeTo(2, 3)],
    ]);
    expect(found.buildings).toHaveLength(1);
  });

  it("reads single parking spaces and rows of them as places", () => {
    const space = { amenity: "parking_space" };
    const found = parseSurroundings(
      [
        { type: "node", id: 1, tags: space, lat: 1, lon: 2 },
        {
          type: "way",
          id: 2,
          tags: { ...space, capacity: "12" },
          center: { lat: 3, lon: 4 },
        },
        { type: "way", id: 3, tags: { ...space, capacity: "yes" } },
      ],
      "2026-12-22",
    );
    expect(found.spaces).toEqual([
      { at: [2, 1], count: 1 },
      { at: [4, 3], count: 12 },
    ]);
    expect(found.parking).toEqual([]);
  });

  it("keeps the holes of a multipolygon", () => {
    const { parking } = parseSurroundings(
      [
        {
          type: "relation",
          id: 9,
          tags: { amenity: "parking" },
          members: [
            { type: "way", role: "outer", geometry: square },
            {
              type: "way",
              role: "inner",
              geometry: points([1, 1], [2, 1], [2, 2], [1, 1]),
            },
          ],
        },
      ],
      "2026-12-22",
    );
    expect(parking[0].geometry.coordinates).toHaveLength(2);
  });
});

describe("assembleRings", () => {
  it("chains member ways in any direction and drops an open chain", () => {
    const members = [
      { type: "way", role: "outer", geometry: points([0, 0], [4, 0], [4, 4]) },
      { type: "way", role: "", geometry: points([0, 0], [0, 4], [4, 4]) },
      { type: "way", role: "outer", geometry: points([9, 9], [9, 8]) },
    ];
    const rings = assembleRings(members, "outer");
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
  });
});

describe("osmSurroundings", () => {
  it("asks for ways and relations with their full geometry", () => {
    const query = surroundingsQuery(40, -83);
    expect(query).toContain('relation(around:600,40,-83)["amenity"="parking"]');
    expect(query).toContain("out tags geom;");
    expect(query.trim().endsWith("out tags center;")).toBe(true);
  });

  it("asks once for a store and keeps the answer", async () => {
    mocks.fetchOverpass.mockResolvedValue({
      elements: [
        { type: "way", id: 1, tags: { amenity: "parking" }, geometry: square },
      ],
    });
    const [a, b] = await Promise.all([
      osmSurroundings(40, -83),
      osmSurroundings(40, -83),
    ]);
    expect(a).toBe(b);
    await osmSurroundings(40, -83);
    expect(mocks.fetchOverpass).toHaveBeenCalledTimes(1);
  });

  it("does not store that no server answered", async () => {
    mocks.fetchOverpass.mockRejectedValue(new Error("OSM_UNAVAILABLE: x"));
    mocks.tiles.mockRejectedValue(new Error("HTTP 503"));
    await expect(osmSurroundings(40, -83)).rejects.toThrow(
      /^OSM_UNAVAILABLE: .*HTTP 503/,
    );
    expect(mocks.cache.size).toBe(0);
  });

  it("reads the tiles where no Overpass server answers, and leaves those alone for a while", async () => {
    vi.useFakeTimers();
    try {
      mocks.fetchOverpass.mockRejectedValue(new Error("OSM_UNAVAILABLE: x"));
      const nothing = { parking: [], buildings: [], shops: [] };
      const found = {
        ...nothing,
        detail: "tiles" as const,
        retrievedOn: "2026-12-22",
      };
      mocks.tiles.mockResolvedValue(found);
      // Nothing mapped is an answer.
      expect(await osmSurroundings(40, -83)).toEqual(found);
      await osmSurroundings(41, -83);
      expect(mocks.tiles).toHaveBeenCalledTimes(2);
      expect(mocks.fetchOverpass).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(11 * 60_000);
      mocks.fetchOverpass.mockResolvedValue({ elements: [] });
      expect((await osmSurroundings(42, -83)).detail).toBeUndefined();
      expect(mocks.tiles).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends one caller's wait, and the request with the last one", async () => {
    let request: AbortSignal | undefined;
    mocks.fetchOverpass.mockImplementation(
      (_query: string, { signal }: { signal: AbortSignal }) => {
        request = signal;
        return new Promise(() => undefined);
      },
    );
    const [first, second] = [new AbortController(), new AbortController()];
    const a = osmSurroundings(40, -83, first.signal);
    const b = osmSurroundings(40, -83, second.signal);
    first.abort();
    await expect(a).rejects.toThrow(/abort/);
    expect(request?.aborted).toBe(false);
    second.abort();
    await expect(b).rejects.toThrow(/abort/);
    expect(request?.aborted).toBe(true);
    expect(mocks.fetchOverpass).toHaveBeenCalledTimes(1);
  });
});
