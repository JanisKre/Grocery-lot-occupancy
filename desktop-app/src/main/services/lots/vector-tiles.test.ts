import { gzipSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { geometryAreaSqm } from "@shared/boundary-geometry-utils";

const mocks = vi.hoisted(() => ({
  kept: new Map<string, Buffer>(),
  fetch: vi.fn(),
}));
vi.mock("../core/cache.service", () => ({
  TTL: { osmVector: 7 * 86_400_000 },
  tileCacheGet: (key: string) => mocks.kept.get(key) ?? null,
  tileCacheSet: (key: string, data: Buffer) => mocks.kept.set(key, data),
  pruneExpired: () => 0,
}));
vi.mock("../core/http.service", async (original) => ({
  ...(await original<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetch,
}));

import { findLots, proposedOutline } from "./lot-finder";
import { readVectorTile } from "./mvt";
import { tileSurroundings } from "./vector-tiles";
import { RECORDED_STORE, RECORDED_TILES } from "./vector-tiles.test-support";

const { lat, lon } = RECORDED_STORE;
/** One layer "x" without features. */
const BLANK_TILE = Buffer.from([26, 3, 10, 1, 120]).toString("base64");
/** The neighbours to the west hold nothing the store needs. */
const tileOf = (url: string): Buffer =>
  Buffer.from(
    RECORDED_TILES[/\/(14\/\d+\/\d+)\.mvt$/.exec(url)![1]] ?? BLANK_TILE,
    "base64",
  );
const serve = (body: (url: string) => Buffer | string): void =>
  void mocks.fetch.mockImplementation(
    async (url: string) => new Response(new Uint8Array(Buffer.from(body(url)))),
  );

beforeEach(() => {
  mocks.kept.clear();
  mocks.fetch.mockReset();
  serve(tileOf);
});

describe("tileSurroundings", () => {
  it("joins a lot that lies across two tiles and finds it for the store", async () => {
    const around = await tileSurroundings(lat, lon, 600);
    expect(around.detail).toBe("tiles");
    expect(around.parking).toHaveLength(2);
    // Two tiles' worth of buildings, one feature each, taken apart.
    expect(around.buildings).toHaveLength(24);
    expect(around.shops).toHaveLength(8);

    const found = findLots(around, lat, lon);
    const outline = proposedOutline(found, around)!;
    expect(outline).toMatchObject({ detail: "tiles", needsCheck: true });
    expect(outline.areaSqm).toBeCloseTo(44_462, -1);
    expect(outline.polygon.type).toBe("Polygon");
    expect(outline.osm![0]).toMatch(/^tile\/\d{16}$/);
  });

  it("names an area the same whichever store asks", async () => {
    const here = await tileSurroundings(lat, lon, 600);
    const there = await tileSurroundings(lat - 0.002, lon + 0.001, 600);
    const biggest = (areas: typeof here.parking): string =>
      [...areas].sort(
        (a, b) => geometryAreaSqm(b.geometry) - geometryAreaSqm(a.geometry),
      )[0].osm;
    expect(biggest(there.parking)).toBe(biggest(here.parking));
  });

  it("asks for each tile once and keeps it", async () => {
    await tileSurroundings(lat, lon, 600);
    await tileSurroundings(lat, lon, 600);
    expect(mocks.fetch.mock.calls.map(([url]) => url as string)).toEqual([
      "https://vector.openstreetmap.org/shortbread_v1/14/4501/6093.mvt",
      "https://vector.openstreetmap.org/shortbread_v1/14/4501/6094.mvt",
      "https://vector.openstreetmap.org/shortbread_v1/14/4502/6093.mvt",
      "https://vector.openstreetmap.org/shortbread_v1/14/4502/6094.mvt",
    ]);
  });

  it("reads tiles that arrive packed", async () => {
    serve((url) => gzipSync(tileOf(url)));
    expect((await tileSurroundings(lat, lon, 600)).parking).toHaveLength(2);
  });

  it("does not take tiles without anything for an empty map", async () => {
    for (const blank of [Buffer.alloc(0), Buffer.from(BLANK_TILE, "base64")]) {
      serve(() => blank);
      await expect(tileSurroundings(lat, lon, 600)).rejects.toThrow(/empty/);
    }
    mocks.kept.clear();
    // One without bytes is right next to the sea, but is asked for again.
    serve((url) => (url.includes("/4501/") ? Buffer.alloc(0) : tileOf(url)));
    expect((await tileSurroundings(lat, lon, 600)).parking).toHaveLength(2);
    expect(mocks.kept.size).toBe(2);
  });

  it("does not take an error page or a failure for an empty map", async () => {
    serve(() => "<html><body>runtime error</body></html>");
    await expect(tileSurroundings(lat, lon, 600)).rejects.toThrow(/tile/);
    mocks.fetch.mockResolvedValue(new Response("", { status: 503 }));
    await expect(tileSurroundings(lat, lon, 600)).rejects.toThrow("HTTP 503");
    expect(mocks.kept.size).toBe(0);
  });
});

describe("readVectorTile", () => {
  /** One layer with one square with a hole, one point and one line. */
  const field = (n: number, body: number[]): number[] => [
    n * 8 + 2,
    body.length,
    ...body,
  ];
  const text = (n: number, value: string): number[] =>
    field(n, [...new TextEncoder().encode(value)]);
  const layer = [
    ...text(1, "sites"),
    // Tags 0→0 and 1→1, a polygon of two rings.
    ...field(2, [
      ...field(2, [0, 0, 1, 1]),
      ...[24, 3],
      ...field(4, [
        ...[9, 0, 0, 26, 20, 0, 0, 20, 19, 0, 15],
        ...[9, 4, 15, 26, 0, 8, 8, 0, 0, 7, 15],
      ]),
    ]),
    ...field(2, [24, 1, ...field(4, [17, 2, 4, 6, 8])]),
    ...field(2, [24, 2, ...field(4, [9, 0, 0, 10, 1, 1])]),
    ...text(3, "kind"),
    ...text(3, "lanes"),
    ...field(4, text(1, "parking")),
    ...field(4, [48, 5]),
    ...[40, 128, 32],
  ];
  const tile = Uint8Array.from(field(3, layer));

  it("reads tags, points, lines and closed rings", () => {
    const [{ name, extent, features }] = readVectorTile(tile, ["sites"]);
    expect([name, extent]).toEqual(["sites", 4096]);
    expect(features[0]).toMatchObject({
      type: "polygon",
      tags: { kind: "parking", lanes: -3 },
    });
    expect(features[0].parts).toHaveLength(2);
    expect(features[0].parts[0]).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ]);
    expect(features[1]).toMatchObject({
      type: "point",
      parts: [[[1, 2]], [[4, 6]]],
    });
    expect(features[2].parts).toEqual([
      [
        [0, 0],
        [-1, -1],
      ],
    ]);
    expect(readVectorTile(tile, ["roads"])).toEqual([]);
  });

  it("refuses data that ends early, wherever it is cut", () => {
    for (let length = 1; length < tile.length; length++)
      expect(() => readVectorTile(tile.subarray(0, length), ["sites"])).toThrow(
        /^Malformed vector tile/,
      );
  });
});
