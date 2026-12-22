import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  countedImage,
  lotAround,
  storeInput,
  testProfile,
} from "../profile.test-setup";

const mocks = vi.hoisted(() => ({
  surroundings: vi.fn(),
  model: "test@1" as string | null,
  start: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { getPath: () => testProfile, getAppPath: () => process.cwd() },
  utilityProcess: {},
}));
vi.mock("../lots/osm-areas", async (original) => ({
  ...(await original<typeof import("../lots/osm-areas")>()),
  osmSurroundings: mocks.surroundings,
}));
vi.mock("../imagery/detection.service", () => ({
  activeModelId: () => mocks.model,
  sweepVehicles: vi.fn(),
  isCustomDetector: () => false,
}));

import type { Job, JobEvent, JobStart, Store } from "@shared/types";
import { writeSeriesHeader } from "../../db/image-series.repo";
import type { ScanProgress } from "@shared/image-series";
import { scans } from "../image-series";
import type { OsmSurroundings } from "../lots/osm-areas";
import {
  createExample,
  createWatchlist,
  deleteWatchlist,
  loadWatchlist,
  updateStore,
} from "../watchlists/watchlists.service";
import { JobRunner } from "./jobs.service";

/** A store building with a parking area next to it. */
function around(lat: number, lon: number): OsmSurroundings {
  return {
    shops: [],
    retrievedOn: "2026-12-22",
    buildings: [
      {
        osm: "way/1",
        tags: { building: "retail", shop: "supermarket" },
        geometry: lotAround(lat, lon, 0.0002),
      },
    ],
    parking: [
      {
        osm: "way/2",
        tags: { amenity: "parking" },
        geometry: lotAround(lat - 0.0008, lon),
      },
    ],
  };
}

async function run(
  request: JobStart,
  during: (event: JobEvent, runner: JobRunner) => void = () => undefined,
): Promise<{ job: Job; events: JobEvent[] }> {
  const runner = new JobRunner();
  const events: JobEvent[] = [];
  const ended = new Promise<Job>((resolve) =>
    runner.onEvent((event) => {
      events.push(event);
      during(event, runner);
      if (event.job.state !== "running") resolve(event.job);
    }),
  );
  expect(runner.start(request).state).toBe("running");
  return { job: await ended, events };
}

const request = (kind: JobStart["kind"], watchlistId: string): JobStart => ({
  kind,
  watchlistId,
  storeIds: null,
  redo: false,
});

beforeEach(() => {
  mocks.model = "test@1";
  mocks.surroundings.mockReset();
  mocks.surroundings.mockImplementation(async (lat: number, lon: number) =>
    around(lat, lon),
  );
});

describe("reading outlines", () => {
  it("stores a proposal to check and leaves drawn outlines alone", async () => {
    const list = createWatchlist("w", [storeInput(0), storeInput(1)]);
    const drawn = { watchlistId: list.id, storeId: list.stores[0].id };
    updateStore(drawn, { lot: { polygon: lotAround(40, -83) } });
    const { job, events } = await run(request("outlines", list.id));
    expect(job).toMatchObject({
      state: "done",
      total: 2,
      done: 2,
      failed: 0,
      skipped: { "up-to-date": 1 },
    });
    expect(events.filter((e) => e.store).map((e) => e.store!.name)).toEqual([
      "Store 1",
    ]);
    const [first, second] = loadWatchlist(list.id)!.stores;
    expect(first.lot?.source).toBe("manual");
    expect(second.lot).toMatchObject({
      source: "osm",
      needsCheck: true,
      osm: ["way/2"],
      date: "2026-12-22",
    });
  });

  it("asks both stores that would get the same parking area", async () => {
    // 1 km apart in the list, but the map gives both the area of the first.
    mocks.surroundings.mockImplementation(async (lat: number, lon: number) => ({
      ...around(lat, lon),
      parking: around(lat, lon).parking.map((p) => ({ ...p, osm: "way/77" })),
    }));
    const list = createWatchlist(
      "w",
      [0, 1, 2].map((n) => storeInput(n)),
    );
    const own = { watchlistId: list.id, storeId: list.stores[1].id };
    updateStore(own, { ownLot: true });
    const { events } = await run(request("outlines", list.id));
    const signs = loadWatchlist(list.id)!.stores.map((s) => s.lot?.mayBeShared);
    // The second had been answered before; its answer stands.
    expect(signs).toEqual([["other-store"], ["other-store"], ["other-store"]]);
    const sent = events.flatMap((e) => (e.store ? [e.store.name] : []));
    expect(sent).toEqual(["Store 0", "Store 0", "Store 1", "Store 2"]);
  });

  it("keeps the opening date of the shop or its building", async () => {
    const dated = async (
      building: string | undefined,
      shop: string,
    ): Promise<string | undefined> => {
      mocks.surroundings.mockImplementation(
        async (lat: number, lon: number) => {
          const found = around(lat, lon);
          if (building) found.buildings[0].tags.start_date = building;
          return {
            ...found,
            openings: [
              { osm: "node/9", date: "2024" },
              { osm: "node/5", date: shop },
            ],
          };
        },
      );
      const list = createWatchlist("w", [storeInput(0, { osm: "node/5" })]);
      const { events } = await run(request("outlines", list.id));
      const [stored] = loadWatchlist(list.id)!.stores;
      expect(events.find((e) => e.store)?.store).toEqual(stored);
      return stored.openedOn;
    };
    // The later one: a new shop in an old building.
    expect(await dated("1965", "2018-05-14")).toBe("2018-05-14");
    expect(await dated("2019-03", "~1990")).toBe("2019-03");
    expect(await dated(undefined, "2019-02-30")).toBeUndefined();
  });

  it("says when no parking area is mapped", async () => {
    mocks.surroundings.mockResolvedValue({ ...around(40, -83), parking: [] });
    const list = createWatchlist("w", [storeInput(0)]);
    const { job } = await run(request("outlines", list.id));
    expect(job.skipped).toEqual({ "no-parking-mapped": 1 });
  });

  it("remembers that nothing is mapped and asks again only when told to", async () => {
    const nothing = { ...around(40, -83), parking: [] };
    mocks.surroundings.mockResolvedValue(nothing);
    const list = createWatchlist("w", [storeInput(0)]);
    const ref = { watchlistId: list.id, storeId: list.stores[0].id };
    const stored = (): Store => loadWatchlist(list.id)!.stores[0];
    const first = await run(request("outlines", list.id));
    const lotLookup = { date: "2026-12-22", found: false };
    expect(stored().lotLookup).toEqual(lotLookup);
    expect(first.events.find((e) => e.store)?.store).toEqual(stored());

    const second = await run(request("outlines", list.id));
    expect(second.job.skipped).toEqual({ "no-parking-mapped": 1 });
    expect(mocks.surroundings).toHaveBeenCalledTimes(1);

    // It goes when the store moves, or gets an outline by hand or by the job.
    expect(updateStore(ref, { notes: "x" }).lotLookup).toEqual(lotLookup);
    const moved = updateStore(ref, { lat: 40.01 });
    expect(moved.lotLookup).toBeUndefined();
    await run(request("outlines", list.id));
    expect(stored().lotLookup).toEqual(lotLookup);
    const polygon = lotAround(40.01, -83);
    expect(updateStore(ref, { lot: { polygon } }).lotLookup).toBeUndefined();
    updateStore(ref, { lot: null });
    await run(request("outlines", list.id));
    mocks.surroundings.mockResolvedValue(around(40.01, -83));
    await run({ ...request("outlines", list.id), redo: true });
    // The kept answer of the last time is passed over.
    expect(mocks.surroundings.mock.lastCall?.[3]).toBe(true);
    expect(stored()).toMatchObject({ lot: { source: "osm" } });
    expect(stored().lotLookup).toBeUndefined();
  });

  it("does not take a server that fails for an empty map", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.surroundings.mockRejectedValue(new Error("OSM_UNAVAILABLE: x"));
    const list = createWatchlist("w", [storeInput(0)]);
    const { job } = await run(request("outlines", list.id));
    expect(job.failed).toBe(1);
    expect(loadWatchlist(list.id)!.stores[0].lotLookup).toBeUndefined();
  });

  it("ends after three stores in a row without an answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const reason = "OSM_UNAVAILABLE: no server answered (a.example: HTTP 504).";
    mocks.surroundings.mockRejectedValue(new Error(reason));
    const list = createWatchlist(
      "w",
      [0, 1, 2, 3, 4].map((n) => storeInput(n)),
    );
    const { job } = await run(request("outlines", list.id));
    expect(job).toMatchObject({ state: "failed", done: 3, failed: 3 });
    expect(job.error).toBe(reason);
    expect(job.failures).toEqual(
      list.stores
        .slice(0, 3)
        .map(({ id, name }) => ({ storeId: id, name, error: reason })),
    );
    expect(log).toHaveBeenCalledTimes(3);
    expect(log.mock.calls[0][0]).toContain(reason);
  });

  it("stops when cancelled and keeps what it stored", async () => {
    const list = createWatchlist(
      "w",
      [0, 1, 2].map((n) => storeInput(n)),
    );
    const { job } = await run(request("outlines", list.id), (event, runner) => {
      if (event.store) runner.cancel(event.job.id);
    });
    expect(job).toMatchObject({ state: "cancelled", done: 1 });
  });
});

describe("stopping", () => {
  /** An answer that never comes, but ends with the signal as a request does. */
  const hang = (
    _lat: number,
    _lon: number,
    signal: AbortSignal,
  ): Promise<never> =>
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason as Error)),
    );

  it("ends the running request, by hand or with the watchlist", async () => {
    const logged = vi.spyOn(console, "error");
    const ways = {
      cancelled: (runner: JobRunner, job: Job) => runner.cancel(job.id),
      // What the window tells apart: here nothing is left to speak of.
      removed: (runner: JobRunner, job: Job) => {
        runner.cancelWatchlist(job.watchlistId);
        deleteWatchlist(job.watchlistId);
      },
    };
    for (const [state, stop] of Object.entries(ways)) {
      mocks.surroundings.mockImplementation(hang);
      const list = createWatchlist("w", [storeInput(0)]);
      const began = performance.now();
      const { job } = await run(
        request("outlines", list.id),
        (event, runner) => {
          if (event.job.current) setTimeout(() => stop(runner, event.job), 5);
        },
      );
      expect(job).toMatchObject({ state, done: 0, failures: [] });
      expect(performance.now() - began).toBeLessThan(1_000);
    }
    expect(logged).not.toHaveBeenCalled();
  });

  it("leaves the jobs of other watchlists alone", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const { job } = await run(request("outlines", list.id), (_, runner) =>
      runner.cancelWatchlist("another"),
    );
    expect(job.state).toBe("done");
  });
});

describe("starting", () => {
  it("refuses the example, a second job of the kind and a missing model", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const runner = new JobRunner();
    expect(() => runner.start(request("outlines", createExample().id))).toThrow(
      /^SYNTHETIC_READONLY/,
    );
    const ended = new Promise((resolve) =>
      runner.onEvent((e) => e.job.state !== "running" && resolve(null)),
    );
    runner.start(request("outlines", list.id));
    expect(() => runner.start(request("outlines", list.id))).toThrow(
      /^JOB_BUSY/,
    );
    await ended;
    expect(runner.list()).toHaveLength(1);
    mocks.model = null;
    expect(() => runner.start(request("scan", list.id))).toThrow(
      /^SCAN_NEEDS_MODEL/,
    );
  });
});

describe("counting images", () => {
  it("passes over stores without a lot of their own and counted ones", async () => {
    const list = createWatchlist(
      "w",
      [0, 1, 2, 3].map((n) => storeInput(n)),
    );
    const [, shared, counted, due] = list.stores;
    const lot = (
      s: typeof shared,
    ): { polygon: ReturnType<typeof lotAround> } => ({
      polygon: lotAround(s.lat, s.lon),
    });
    const ref = (
      s: typeof shared,
    ): { watchlistId: string; storeId: string } => ({
      watchlistId: list.id,
      storeId: s.id,
    });
    updateStore(ref(shared), { lot: lot(shared), ownLot: false });
    updateStore(ref(counted), { lot: lot(counted) });
    updateStore(ref(due), { lot: lot(due) });
    countedImage(ref(counted), counted, "2024-04-10", 5);
    writeSeriesHeader(ref(counted), {
      lat: counted.lat,
      lon: counted.lon,
      discoveredAt: "2026-12-01T00:00:00.000Z",
    });
    const start = vi.spyOn(scans, "start").mockImplementation((_, store) => {
      const progress = {
        watchlistId: list.id,
        storeId: store.id,
        state: "done" as const,
        done: 1,
        total: 1,
        failed: 0,
      };
      return { progress, ended: Promise.resolve(progress) };
    });
    const { job } = await run(request("scan", list.id));
    expect(job).toMatchObject({
      state: "done",
      done: 4,
      skipped: { "no-outline": 1, "not-own-lot": 1, "up-to-date": 1 },
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][1].id).toBe(due.id);
    start.mockRestore();
  });

  it("names no number of images until it is known", async () => {
    const { id, stores } = createWatchlist("w", [storeInput(0)]);
    const [{ id: storeId, lat, lon }] = stores;
    updateStore(
      { watchlistId: id, storeId },
      { lot: { polygon: lotAround(lat, lon) } },
    );
    let tell: (progress: ScanProgress) => void = () => undefined;
    vi.spyOn(scans, "onProgress").mockImplementation((listener) => {
      tell = listener;
      return () => true;
    });
    const at = { watchlistId: id, storeId, failed: 0 };
    vi.spyOn(scans, "start").mockImplementation(() => {
      tell({ ...at, state: "discovering", done: 0, total: 0 });
      tell({ ...at, state: "scanning", done: 0, total: 7 });
      const progress = { ...at, state: "done" as const, done: 7, total: 7 };
      return { progress, ended: Promise.resolve(progress) };
    });
    const { events } = await run(request("scan", id));
    const totals = events.map((e) => e.job.current?.imagesTotal);
    expect(totals).toEqual([undefined, 7, 7, undefined]);
    vi.restoreAllMocks();
  });
});
