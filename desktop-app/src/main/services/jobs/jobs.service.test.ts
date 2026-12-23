import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import {
  countedImage,
  lotAround,
  storeInput,
  testProfile,
} from "../profile.test-setup";

const mocks = vi.hoisted(() => ({
  surroundings: vi.fn(),
  kept: vi.fn(),
  model: "test@1" as string | null,
  download: vi.fn(),
  archive: vi.fn(),
  /** When the last image source was added. */
  sourcesSince: "",
}));
vi.mock("electron", () => ({
  app: {
    getPath: () => testProfile,
    getAppPath: () => process.cwd(),
    getLocale: () => "en",
  },
  utilityProcess: {},
}));
vi.mock("../lots/osm-areas", async (original) => ({
  ...(await original<typeof import("../lots/osm-areas")>()),
  osmSurroundings: mocks.surroundings,
  surroundingsKept: mocks.kept,
}));
vi.mock("../imagery/lot-images.service", () => ({
  lotImages: mocks.archive,
  hasNewSources: (at: string) => at < mocks.sourcesSince,
}));
vi.mock("../imagery/model.service", () => ({
  downloadModel: mocks.download,
}));
vi.mock("../imagery/detection.service", () => ({
  activeModelId: () => mocks.model,
  sweepVehicles: vi.fn(),
  isCustomDetector: () => false,
}));

import { addDays } from "@shared/analysis/dates";
import type { Job, JobEvent, JobStart, LotOutline, Store } from "@shared/types";
import {
  listScenes,
  saveScannedScene,
  writeSeriesHeader,
} from "../../db/image-series.repo";
import type { ScanProgress } from "@shared/image-series";
import { scans } from "../image-series";
import type { OsmSurroundings } from "../lots/osm-areas";
import {
  addStores,
  createExample,
  createWatchlist,
  deleteWatchlist,
  loadWatchlist,
  proposeOutline,
  updateStore,
} from "../watchlists/watchlists.service";
import { JobRunner } from "./jobs.service";

/** Counting is the scan queue's own work (scan.service.test.ts). */
const mockScans = (): MockInstance<typeof scans.start> =>
  vi.spyOn(scans, "start").mockImplementation((watchlistId, { id }) => {
    const progress = {
      watchlistId,
      storeId: id,
      state: "done" as const,
      done: 1,
      total: 1,
      failed: 0,
    };
    return { progress, ended: Promise.resolve(progress) };
  });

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

/** Neither a parking area nor ground for one: a building of 2 km. */
function noRoom(lat: number, lon: number): OsmSurroundings {
  const [building] = around(lat, lon).buildings;
  const geometry = lotAround(lat, lon, 0.01);
  return {
    ...around(lat, lon),
    parking: [],
    buildings: [{ ...building, geometry }],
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

const request = (watchlistId: string): JobStart => ({
  kind: "analyse",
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
  mocks.kept.mockReset();
  mocks.kept.mockReturnValue(true);
  mocks.download.mockReset();
  mocks.archive.mockReset();
  mocks.archive.mockResolvedValue({ candidates: [] });
  vi.restoreAllMocks();
  mockScans();
});

describe("reading outlines", () => {
  it("stores a proposal to check and leaves drawn outlines alone", async () => {
    const list = createWatchlist("w", [storeInput(0), storeInput(1)]);
    const drawn = { watchlistId: list.id, storeId: list.stores[0].id };
    updateStore(drawn, { lot: { polygon: lotAround(40, -83) } });
    const { job, events } = await run(request(list.id));
    expect(job).toMatchObject({
      state: "done",
      total: 2,
      done: 2,
      failed: 0,
      skipped: {},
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
    const { events } = await run(request(list.id));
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
      const { events } = await run(request(list.id));
      const [stored] = loadWatchlist(list.id)!.stores;
      expect(events.find((e) => e.store)?.store).toEqual(stored);
      return stored.openedOn;
    };
    // The later one: a new shop in an old building.
    expect(await dated("1965", "2018-05-14")).toBe("2018-05-14");
    expect(await dated("2019-03", "~1990")).toBe("2019-03");
    expect(await dated(undefined, "2019-02-30")).toBeUndefined();
  });

  it("estimates an area where none is mapped, until there is a better one", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const [{ id: storeId, lat, lon }] = list.stores;
    const stored = (): Store => loadWatchlist(list.id)!.stores[0];
    const unmapped = { ...around(lat, lon), parking: [] };
    mocks.surroundings.mockResolvedValue(unmapped);
    const { job } = await run(request(list.id));
    expect(job).toMatchObject({ state: "done", done: 1, skipped: {} });
    expect(scans.start).toHaveBeenCalledTimes(1);
    expect(stored().lot).toMatchObject({
      source: "estimated",
      needsCheck: true,
    });
    expect(stored().lotLookup).toBeUndefined();

    // Mapped by now: that takes its place, and stays when it is gone again.
    mocks.surroundings.mockResolvedValue(around(lat, lon));
    await run({ ...request(list.id), storeIds: [storeId] });
    expect(stored().lot?.source).toBe("osm");
    mocks.surroundings.mockResolvedValue(unmapped);
    await run({ ...request(list.id), redo: true });
    expect(stored().lot?.source).toBe("osm");

    const ref = { watchlistId: list.id, storeId };
    updateStore(ref, { lot: null });
    await run(request(list.id));
    updateStore(ref, { lot: { polygon: lotAround(lat, lon, 0.0003) } });
    mocks.surroundings.mockResolvedValue(around(lat, lon));
    await run({ ...request(list.id), redo: true });
    expect(stored().lot).toMatchObject({ source: "manual", needsCheck: false });
  });

  it("leaves a second between two stores it asks the servers for", async () => {
    // Asked over the network once per place; then the answer is kept.
    const askedAt = new Map<number, number>();
    mocks.kept.mockImplementation((_: number, lon: number) => askedAt.has(lon));
    mocks.surroundings.mockImplementation(async (lat: number, lon: number) => {
      if (!askedAt.has(lon)) askedAt.set(lon, performance.now());
      return around(lat, lon);
    });
    const list = createWatchlist("w", [storeInput(0), storeInput(1)]);
    await run(request(list.id));
    const [first, second] = [...askedAt.values()];
    expect(askedAt.size).toBe(2);
    expect(second - first).toBeGreaterThan(950);
  });

  it("says when there is no room for a lot either", async () => {
    mocks.surroundings.mockResolvedValue(noRoom(40, -83));
    const list = createWatchlist("w", [storeInput(0)]);
    const { job } = await run(request(list.id));
    expect(job.skipped).toEqual({ "no-parking-mapped": 1 });
  });

  it("remembers that nothing was found until there is an outline", async () => {
    mocks.surroundings.mockImplementation(async (lat: number, lon: number) =>
      noRoom(lat, lon),
    );
    const list = createWatchlist("w", [storeInput(0)]);
    const ref = { watchlistId: list.id, storeId: list.stores[0].id };
    const stored = (): Store => loadWatchlist(list.id)!.stores[0];
    const first = await run(request(list.id));
    const lotLookup = { date: "2026-12-22", found: false };
    expect(stored().lotLookup).toEqual(lotLookup);
    expect(first.events.find((e) => e.store)?.store).toEqual(stored());

    const second = await run(request(list.id));
    expect(second.job.skipped).toEqual({ "no-parking-mapped": 1 });
    // The kept answer will do.
    expect(mocks.surroundings.mock.lastCall?.[3]).toBeFalsy();

    // It goes when the store moves, or gets an outline by hand or by the job.
    expect(updateStore(ref, { notes: "x" }).lotLookup).toEqual(lotLookup);
    const moved = updateStore(ref, { lat: 40.01 });
    expect(moved.lotLookup).toBeUndefined();
    await run(request(list.id));
    expect(stored().lotLookup).toEqual(lotLookup);
    const polygon = lotAround(40.01, -83);
    expect(updateStore(ref, { lot: { polygon } }).lotLookup).toBeUndefined();
    updateStore(ref, { lot: null });
    await run(request(list.id));
    mocks.surroundings.mockResolvedValue(around(40.01, -83));
    mocks.surroundings.mockClear();
    await run({ ...request(list.id), redo: true });
    // The kept answer of the last time is passed over.
    expect(mocks.surroundings.mock.calls[0][3]).toBe(true);
    expect(stored()).toMatchObject({ lot: { source: "osm" } });
    expect(stored().lotLookup).toBeUndefined();
  });

  it("does not take a server that fails for an empty map", async () => {
    mocks.surroundings.mockRejectedValue(new Error("OSM_UNAVAILABLE: x"));
    const list = createWatchlist("w", [storeInput(0)]);
    const { job } = await run(request(list.id));
    expect(job).toMatchObject({ failed: 0, awaitingMap: 1 });
    const [{ lot, lotLookup }] = loadWatchlist(list.id)!.stores;
    expect(lot?.estimateReason).toBe("no-map-answer");
    expect(lotLookup).toBeUndefined();
  });

  it("estimates and counts while no map server answers, and catches up", async () => {
    mocks.kept.mockReturnValue(false);
    const silent = new Error("OSM_UNAVAILABLE: neither answered (HTTP 504).");
    mocks.surroundings.mockRejectedValue(silent);
    const list = createWatchlist(
      "w",
      [0, 1, 2].map((n) => storeInput(n)),
    );
    const [first, , last] = list.stores;
    const drawn = { watchlistId: list.id, storeId: last.id };
    const polygon = lotAround(last.lat, last.lon);
    updateStore(drawn, { lot: { polygon } });
    const lots = (): Array<Store["lot"]> =>
      loadWatchlist(list.id)!.stores.map((s) => s.lot);
    const { job } = await run(request(list.id));
    // The drawn one has no image here that lacks its buildings.
    expect(job).toMatchObject({
      state: "done",
      done: 3,
      failed: 0,
      failures: [],
      awaitingMap: 2,
    });
    expect(scans.start).toHaveBeenCalledTimes(3);
    expect(lots()[0]).toMatchObject({
      source: "estimated",
      estimateReason: "no-map-answer",
    });
    // Asked once; the others do not wait for the same silence.
    expect(mocks.surroundings).toHaveBeenCalledTimes(1);

    // Still silent: the store stays as it is and is not called finished.
    writeSeriesHeader(
      { watchlistId: list.id, storeId: first.id },
      { lat: first.lat, lon: first.lon, discoveredAt: "2026-12-01T00:00:00Z" },
    );
    const again = await run(request(list.id));
    expect(again.job).toMatchObject({ awaitingMap: 2, failed: 0, skipped: {} });

    // Answers again: a job over the whole list is enough.
    mocks.kept.mockReturnValue(true);
    mocks.surroundings.mockImplementation(async (lat: number, lon: number) =>
      around(lat, lon),
    );
    const { job: later } = await run(request(list.id));
    expect(later.awaitingMap).toBe(0);
    expect(lots().map((lot) => lot?.source)).toEqual(["osm", "osm", "manual"]);
  });

  it("asks again for a place without a lot after 30 days or when it is named", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const [{ id: storeId, lat, lon }] = list.stores;
    const ref = { watchlistId: list.id, storeId };
    const stored = (): Store => loadWatchlist(list.id)!.stores[0];
    // Its images are counted: only the lot is left to ask for.
    const discoveredAt = "2026-12-01T00:00:00.000Z";
    writeSeriesHeader(ref, { lat, lon, discoveredAt });
    const estimate = (
      daysAgo: number,
      estimateReason?: "not-mapped",
    ): LotOutline => ({
      polygon: lotAround(lat, lon),
      areaSqm: 9_000,
      source: "estimated",
      ...(estimateReason && { estimateReason }),
      date: addDays(new Date().toISOString().slice(0, 10), -daysAgo),
      needsCheck: true,
    });
    const asksFor = async (
      outline: LotOutline,
      change: Partial<JobStart> = {},
    ): Promise<boolean> => {
      updateStore(ref, { lot: null });
      proposeOutline(ref, outline);
      mocks.surroundings.mockClear();
      await run({ ...request(list.id), ...change });
      return mocks.surroundings.mock.calls.length > 0;
    };
    expect(await asksFor(estimate(30, "not-mapped"))).toBe(false);
    expect(stored().lot?.source).toBe("estimated");
    expect(await asksFor(estimate(31, "not-mapped"))).toBe(true);
    expect(stored().lot?.source).toBe("osm");
    const named = { storeIds: [storeId] };
    expect(await asksFor(estimate(0, "not-mapped"), named)).toBe(true);

    // From an earlier version, without the reason: once.
    mocks.surroundings.mockResolvedValue({ ...around(lat, lon), parking: [] });
    expect(await asksFor(estimate(0))).toBe(true);
    // An answer kept from then may be the silence itself.
    expect(mocks.surroundings.mock.lastCall?.[3]).toBe(true);
    expect(stored().lot?.estimateReason).toBe("not-mapped");
    mocks.surroundings.mockClear();
    await run(request(list.id));
    expect(mocks.surroundings).not.toHaveBeenCalled();
  });

  it("reads an outline from the tiles again, but not a confirmed one", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const [{ id: storeId }] = list.stores;
    const stored = (): Store => loadWatchlist(list.id)!.stores[0];
    const answer = (detail?: "tiles"): void =>
      void mocks.surroundings.mockImplementation(
        async (lat: number, lon: number) => ({
          ...around(lat, lon),
          ...(detail && { detail }),
        }),
      );
    answer("tiles");
    await run(request(list.id));
    expect(stored().lot).toMatchObject({ detail: "tiles", needsCheck: true });
    // The servers are back: the full data takes its place, for good.
    answer();
    await run(request(list.id));
    expect(stored().lot?.detail).toBeUndefined();
    answer("tiles");
    await run({ ...request(list.id), redo: true });
    expect(stored().lot?.detail).toBeUndefined();

    updateStore({ watchlistId: list.id, storeId }, { lot: null });
    await run(request(list.id));
    expect(stored().lot?.detail).toBe("tiles");
    updateStore({ watchlistId: list.id, storeId }, { lotConfirmed: true });
    answer();
    await run({ ...request(list.id), redo: true });
    expect(stored().lot).toMatchObject({ detail: "tiles", needsCheck: false });
  });

  it("stops when cancelled and keeps what it stored", async () => {
    const list = createWatchlist(
      "w",
      [0, 1, 2].map((n) => storeInput(n)),
    );
    const { job } = await run(request(list.id), (event, runner) => {
      if (event.store) runner.cancel(event.job.id);
    });
    expect(job).toMatchObject({ state: "cancelled", done: 0, failed: 0 });
    const lots = loadWatchlist(list.id)!.stores.map((s) => s.lot != null);
    expect(lots).toEqual([true, false, false]);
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
      const { job } = await run(request(list.id), (event, runner) => {
        if (event.job.current) setTimeout(() => stop(runner, event.job), 5);
      });
      expect(job).toMatchObject({ state, done: 0, failures: [] });
      expect(performance.now() - began).toBeLessThan(1_000);
    }
    expect(logged).not.toHaveBeenCalled();
  });

  it("leaves the jobs of other watchlists alone", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const { job } = await run(request(list.id), (_, runner) =>
      runner.cancelWatchlist("another"),
    );
    expect(job.state).toBe("done");
  });
});

describe("starting", () => {
  it("refuses the example and a second job", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const runner = new JobRunner();
    expect(() => runner.start(request(createExample().id))).toThrow(
      /^SYNTHETIC_READONLY/,
    );
    const ended = new Promise((resolve) =>
      runner.onEvent((e) => e.job.state !== "running" && resolve(null)),
    );
    runner.start(request(list.id));
    expect(() => runner.start(request(list.id))).toThrow(/^JOB_BUSY/);
    await ended;
    expect(runner.list()).toHaveLength(1);
  });

  it("fetches a missing model first and says how far it is", async () => {
    mocks.model = null;
    mocks.download.mockImplementation(
      async (tell: (received: number, total: number | null) => void) => {
        tell(5, 20);
        mocks.model = "test@1";
      },
    );
    const list = createWatchlist("w", [storeInput(0)]);
    const { job, events } = await run(request(list.id));
    expect(job).toMatchObject({ state: "done", done: 1 });
    expect(events[1].job.current).toMatchObject({
      phase: "model",
      receivedBytes: 5,
      totalBytes: 20,
    });
    const phases = events.map((e) => e.job.current?.phase);
    expect(phases.filter((p, i) => p && p !== phases[i - 1])).toEqual([
      ...["model", "outline", "images"],
    ]);
  });

  it("fails as a whole only without a model", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.model = null;
    mocks.download.mockRejectedValue(new Error("MODEL_UNAVAILABLE: 404"));
    const list = createWatchlist("w", [storeInput(0)]);
    const { job } = await run(request(list.id));
    expect(job).toMatchObject({
      state: "failed",
      done: 0,
      error: "MODEL_UNAVAILABLE: 404",
    });
    expect(mocks.surroundings).not.toHaveBeenCalled();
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
    mocks.surroundings.mockResolvedValue(noRoom(40, -83));
    const start = mockScans();
    const { job } = await run(request(list.id));
    expect(job).toMatchObject({
      state: "done",
      done: 4,
      skipped: { "no-parking-mapped": 1, "not-own-lot": 1, "up-to-date": 1 },
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][1].id).toBe(due.id);

    // Asked for by itself, the shared lot is counted too.
    await run({ ...request(list.id), storeIds: [shared.id] });
    expect(start.mock.lastCall?.[1].id).toBe(shared.id);
  });

  it("looks up the next store's images meanwhile, mapped lot or not", async () => {
    const list = createWatchlist("w", [storeInput(0), storeInput(1)]);
    const [first, second] = list.stores;
    mocks.surroundings.mockImplementation(async (lat: number, lon: number) => ({
      ...around(lat, lon),
      parking: [],
    }));
    vi.spyOn(scans, "onProgress").mockImplementation((listener) => {
      listener({
        watchlistId: list.id,
        storeId: first.id,
        state: "scanning",
        done: 0,
        total: 2,
        failed: 0,
      });
      return () => undefined;
    });
    await run(request(list.id));
    expect(mocks.archive.mock.calls).toEqual([
      [second.lat, second.lon, { radiusM: expect.any(Number) }],
    ]);
  });

  it("fetches missing building outlines for counted images, for a list or one store", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const [store] = list.stores;
    const ref = { watchlistId: list.id, storeId: store.id };
    updateStore(ref, { lot: { polygon: lotAround(store.lat, store.lon) } });
    const key = countedImage(ref, store, "2024-04-10", 5);
    writeSeriesHeader(ref, {
      lat: store.lat,
      lon: store.lon,
      discoveredAt: "2026-12-01T00:00:00.000Z",
    });
    expect((await run(request(list.id))).job.skipped).toEqual({
      "up-to-date": 1,
    });
    const scene = listScenes(ref).find((s) => s.key === key)!;
    saveScannedScene(ref, { ...scene, roofMask: null }, null);
    for (const storeIds of [null, [store.id]]) {
      const { job } = await run({ ...request(list.id), storeIds });
      // Only the buildings: no image is looked for or counted again.
      expect(vi.mocked(scans.start).mock.lastCall?.[2]).toEqual({
        keys: [],
        withoutMap: false,
      });
      expect(job).toMatchObject({ state: "done", awaitingMap: 1 });
    }
  });

  it("looks a finished store up again after an image source was added", async () => {
    const list = createWatchlist("w", [storeInput(0)]);
    const [store] = list.stores;
    const ref = { watchlistId: list.id, storeId: store.id };
    updateStore(ref, { lot: { polygon: lotAround(store.lat, store.lon) } });
    countedImage(ref, store, "2024-04-10", 5);
    writeSeriesHeader(ref, {
      lat: store.lat,
      lon: store.lon,
      discoveredAt: "2026-12-01T00:00:00.000Z",
    });
    const scan = mockScans();
    await run(request(list.id));
    expect(scan).not.toHaveBeenCalled();
    mocks.sourcesSince = "2026-12-02T00:00:00.000Z";
    await run(request(list.id));
    mocks.sourcesSince = "";
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it("names a store whose images could not be counted and goes on", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const list = createWatchlist("w", [storeInput(0), storeInput(1)]);
    const done = mockScans().getMockImplementation()!;
    vi.spyOn(scans, "start").mockImplementation((id, store, options) => {
      const { progress } = done(id, store, options);
      if (store.name !== "Store 0")
        return { progress, ended: Promise.resolve(progress) };
      const failed = {
        ...progress,
        state: "failed" as const,
        error: "SCAN_NO_IMAGES: none",
      };
      return { progress, ended: Promise.resolve(failed) };
    });
    const { job } = await run(request(list.id));
    expect(job).toMatchObject({ state: "done", done: 2, failed: 1 });
    expect(job.failures[0].error).toBe("SCAN_NO_IMAGES: none");
  });

  it("names no number of images until it is known", async () => {
    const { id, stores } = createWatchlist("w", [storeInput(0)]);
    const [{ id: storeId, lat, lon }] = stores;
    const later = addStores(id, [storeInput(1)]).added[0];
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
    const { events } = await run(request(id));
    const seen = events.flatMap(({ job: { current } }) =>
      current?.phase ? [[current.phase, current.imagesTotal]] : [],
    );
    expect(seen.slice(0, 3)).toEqual([
      ["images", undefined],
      ["count", 7],
      ["count", 7],
    ]);
    // The next store's images are looked up meanwhile, once.
    expect(mocks.archive.mock.calls).toEqual([
      [later.lat, later.lon, { radiusM: 125 }],
    ]);
  });
});
