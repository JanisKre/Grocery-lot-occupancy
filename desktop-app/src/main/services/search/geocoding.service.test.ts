import type BetterSqlite3 from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceSuggestionSchema } from "@shared/ipc-schema";

/** Against a real in-memory cache database. */
let memoryDb: BetterSqlite3.Database | null = null;
vi.mock("../../db/cache-database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../db/cache-database")>()),
  getCacheDb: () => memoryDb,
}));
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../core/http.service", () => ({ fetchWithResilience: fetchMock }));

const { openCacheDatabase } = await import("../../db/cache-database");
const { setPolicyForTests } = await import("../core/policy.service");
const { clearGeocodingCache, geocode, geocodeTtlMs, pruneGeocodingCache } =
  await import("./geocoding.service");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 14);
const OWN = "https://geo.corp.example/search";

function put(key: string, expiresAt: number): void {
  memoryDb!
    .prepare("INSERT INTO api_cache (key, value, expires_at) VALUES (?, ?, ?)")
    .run(key, "[]", expiresAt);
}

function keys(): unknown[] {
  return memoryDb!
    .prepare("SELECT key FROM api_cache ORDER BY key")
    .pluck()
    .all();
}

const answer = (hits: unknown[]): Response =>
  new Response(JSON.stringify(hits), { status: 200 });

beforeEach(() => {
  memoryDb = openCacheDatabase(":memory:");
  setPolicyForTests({ geocoding: { nominatimUrl: OWN } });
});
afterEach(() => {
  memoryDb?.close();
  memoryDb = null;
  setPolicyForTests(null);
  fetchMock.mockReset();
});

describe("geocoding cache retention", () => {
  it("keeps answers 30 days unless the policy says otherwise", () => {
    expect(geocodeTtlMs()).toBe(30 * DAY);
    setPolicyForTests({ geocoding: { cacheDays: 7 } });
    expect(geocodeTtlMs()).toBe(7 * DAY);
  });

  it("clears geocoding answers, nothing else", () => {
    put("geocode:v1:main st 1", NOW + DAY);
    put("overpass:abc", NOW + DAY);
    expect(clearGeocodingCache()).toBe(1);
    expect(keys()).toEqual(["overpass:abc"]);
  });

  it("prunes expired answers and those beyond a shortened retention", () => {
    setPolicyForTests({ geocoding: { cacheDays: 7 } });
    put("geocode:v1:expired", NOW - 1);
    put("geocode:v1:fresh", NOW + 3 * DAY);
    put("geocode:v1:stored-under-30-days", NOW + 20 * DAY);
    put("overpass:expired", NOW - 1);
    expect(pruneGeocodingCache(NOW)).toBe(2);
    expect(keys()).toEqual(["geocode:v1:fresh", "overpass:expired"]);
  });
});

describe("geocode", () => {
  it("asks the policy's instance for US addresses and caches the answer", async () => {
    fetchMock.mockImplementation(async () =>
      answer([
        {
          display_name: "Kroger, 100, Main Street, Mason, Ohio, 45040, USA",
          lat: "39.36",
          lon: "-84.31",
          name: "Kroger",
          category: "shop",
          osm_type: "way",
          osm_id: 42,
          place_rank: 30,
          address: {
            house_number: "100",
            road: "Main Street",
            city: "Mason",
            state: "Ohio",
            postcode: "45040",
          },
        },
        {
          display_name: "Main Street, Mason",
          lat: "39.35",
          lon: "-84.3",
          place_rank: 26,
        },
      ]),
    );
    const hits = await geocode(" 100  Main St, Mason OH ");
    expect(hits.map((h) => PlaceSuggestionSchema.parse(h))).toEqual(hits);
    expect(hits[0]).toMatchObject({
      name: "Kroger",
      address: "100 Main Street, Mason, OH 45040",
      state: "OH",
      osm: "way/42",
    });
    expect(hits[0].approximate).toBeUndefined();
    expect(hits[1]).toMatchObject({ approximate: true, state: null });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin).toBe("https://geo.corp.example");
    expect(url.searchParams.get("countrycodes")).toBe("us");
    await geocode("100 main st, mason oh");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails on an error status and asks nothing for an empty query", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 500 }));
    await expect(geocode("x")).rejects.toThrow("Nominatim 500");
    expect(await geocode("  ")).toEqual([]);
  });
});
