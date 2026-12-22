import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cache: new Map<string, Buffer>(),
  fetchWithResilience: vi.fn(),
  getSettings: vi.fn(),
  prune: vi.fn(),
}));

vi.mock("../core/cache.service", () => ({
  tileCacheGet: (key: string) => mocks.cache.get(key) ?? null,
  tileCacheSet: (key: string, bytes: Buffer) => mocks.cache.set(key, bytes),
  tileCacheDelete: (key: string) => mocks.cache.delete(key),
  cacheKeyFragment: (v: string) => v.length.toString(16),
  cached: (_k: string, _t: number, fetcher: () => Promise<unknown>) =>
    fetcher(),
  TTL: { imageryMetadata: 1 },
  pruneExpired: mocks.prune,
  trimCacheToSize: () => 0,
}));
vi.mock("../../db/cache-database", () => ({ reclaimCacheSpace: vi.fn() }));
vi.mock("../core/settings.service", () => ({ getSettings: mocks.getSettings }));
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetchWithResilience,
}));

import type { ImageryCandidate } from "@shared/imagery-sources";
import type { Polygon } from "@shared/types";
import { reclaimCacheSpace } from "../../db/cache-database";
import {
  CAPTURE_RADIUS_M,
  captureImage,
  captureRadiusM,
  pruneExpiredTiles,
} from "./tiles.service";

const LAT = 40;
const LON = -83;
const candidate: ImageryCandidate = {
  id: "wayback:10321:z18",
  kind: "esri-wayback",
  label: "Esri Wayback 2022-03-16",
  capturedAt: "2021-06-18",
  dateSource: "esri-wayback-metadata",
  publishedAt: "2022-03-16",
  resolutionM: 0.3,
  zoom: 18,
  attribution: "Esri",
  wayback: { release: 10321, publishedAt: "2022-03-16" },
};

let png: Buffer;
beforeEach(async () => {
  vi.clearAllMocks();
  mocks.cache.clear();
  mocks.getSettings.mockReturnValue({});
  png = await sharp({
    create: { width: 256, height: 256, channels: 3, background: "#604020" },
  })
    .png()
    .toBuffer();
  mocks.fetchWithResilience.mockImplementation(
    async () => new Response(new Uint8Array(png)),
  );
});

describe("captureImage", () => {
  it("joins every tile around the store at the image's own zoom", async () => {
    const capture = await captureImage(candidate, LAT, LON, 60);
    expect(capture.zoom).toBe(18);
    expect(capture.validTileCount).toBe(capture.tileCount);
    expect(capture.rgba).toHaveLength(capture.width * capture.height * 4);
    expect([...capture.rgba.subarray(0, 4)]).toEqual([0x60, 0x40, 0x20, 255]);
    // The store lies inside, with the radius on every side.
    expect(capture.originLon).toBeLessThan(LON - 60 / 85_300);
    expect(capture.originLat).toBeGreaterThan(LAT + 60 / 111_320);
    const urls = mocks.fetchWithResilience.mock.calls.map((c) => String(c[0]));
    expect(urls.every((u) => u.includes("/tile/10321/18/"))).toBe(true);
  });

  it("asks once more for tiles that failed and leaves the rest grey", async () => {
    const asked = new Map<string, number>();
    mocks.fetchWithResilience.mockImplementation(async (url: string) => {
      const times = (asked.get(url) ?? 0) + 1;
      asked.set(url, times);
      const nth = [...asked.keys()].indexOf(url);
      if (nth === 0) return new Response("no", { status: 500 });
      if (nth === 1 && times === 1) return new Response("no", { status: 500 });
      return new Response(new Uint8Array(png));
    });
    const capture = await captureImage(candidate, LAT, LON, 60);
    expect(capture.tileCount - capture.validTileCount).toBe(1);
    expect(capture.rgba[0]).toBe(128);
  });

  it("stays at its zoom where nothing loads, instead of another picture", async () => {
    mocks.fetchWithResilience.mockResolvedValue(
      new Response("no", { status: 404 }),
    );
    const capture = await captureImage(candidate, LAT, LON, 60);
    expect(capture).toMatchObject({ zoom: 18, validTileCount: 0 });
    expect(mocks.fetchWithResilience).toHaveBeenCalledTimes(capture.tileCount);
  });

  it("does not store an answer that is no image", async () => {
    mocks.fetchWithResilience.mockImplementation(
      async () => new Response("<ServiceException/>"),
    );
    const capture = await captureImage(candidate, LAT, LON, 60);
    expect(capture.validTileCount).toBe(0);
    expect(mocks.cache.size).toBe(0);
  });

  it("serves cached tiles and replaces one that does not decode", async () => {
    await captureImage(candidate, LAT, LON, 60);
    mocks.fetchWithResilience.mockClear();
    const [first] = mocks.cache.keys();
    mocks.cache.set(first, Buffer.from("<html>"));
    const capture = await captureImage(candidate, LAT, LON, 60);
    expect(capture.validTileCount).toBe(capture.tileCount);
    expect(mocks.fetchWithResilience).toHaveBeenCalledTimes(1);
  });

  it("asks for at most eight tiles at once", async () => {
    let inFlight = 0;
    let peak = 0;
    mocks.fetchWithResilience.mockImplementation(async () => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 0));
      inFlight -= 1;
      return new Response(new Uint8Array(png));
    });
    const capture = await captureImage(candidate, LAT, LON, 250);
    expect(capture.tileCount).toBeGreaterThan(8);
    expect(peak).toBeLessThanOrEqual(8);
  });

  it("stops when the scan is cancelled", async () => {
    await expect(
      captureImage(candidate, LAT, LON, 60, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("refuses an image it has no tiles for", async () => {
    await expect(
      captureImage({ ...candidate, kind: "synthetic" }, LAT, LON, 60),
    ).rejects.toThrow(/no tiles/);
  });
});

describe("captureRadiusM", () => {
  const reaching = (metres: number): Polygon => {
    const d = metres / 111_320;
    return {
      type: "Polygon",
      coordinates: [
        [
          [LON, LAT],
          [LON, LAT + d],
          [LON + 0.0001, LAT + d],
          [LON, LAT],
        ],
      ],
    };
  };

  it("grows in steps with the outline that reaches farthest", () => {
    expect(captureRadiusM(LAT, LON, [])).toBe(CAPTURE_RADIUS_M);
    expect(captureRadiusM(LAT, LON, [reaching(80)])).toBe(CAPTURE_RADIUS_M);
    expect(captureRadiusM(LAT, LON, [reaching(80), reaching(230)])).toBe(250);
    expect(captureRadiusM(LAT, LON, [reaching(240)])).toBe(275);
  });
});

describe("pruneExpiredTiles", () => {
  it("shrinks the file once nothing expired is left", () => {
    mocks.prune.mockReturnValue(0);
    pruneExpiredTiles();
    expect(reclaimCacheSpace).toHaveBeenCalled();
  });
});
