import type BetterSqlite3 from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

let db: BetterSqlite3.Database;
vi.mock("../../db/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../db/database")>()),
  getDb: () => db,
  databaseVersion: () => ({ opening: 0, changes: settingsVersion }),
}));
vi.mock("electron", () => ({ app: {}, utilityProcess: {} }));

let datedImagery: DatedImagery[] = [];
let settingsVersion = 0;
vi.mock("../core/settings.service", () => ({
  getSettings: () => ({ datedImagery }),
}));

import { METRES_PER_DEGREE, metresPerDegreeLon } from "@shared/geo";
import { emptyImageryMetadata } from "@shared/imagery-metadata";
import type { ScanProgress, SeriesScene } from "@shared/image-series";
import { ownImageCandidate, type DatedImagery } from "@shared/imagery-own";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { sweepThresholds } from "@shared/threshold-sweep";
import type { Polygon, Store } from "@shared/types";
import { openDatabase } from "../../db/database";
import { listScenes, writeSceneReview } from "../../db/image-series.repo";
import { insertWatchlist } from "../../db/watchlists.repo";
import type { OsmSurroundings } from "../lots/osm-areas";
import { ScanQueue, type ScanDeps } from "./scan.service";
import { readSceneBoxes, readSeries } from "./series.service";

const LAT = 40;
const LON = -83;
const at = (east: number, north: number): [number, number] => [
  LON + east / metresPerDegreeLon(LAT),
  LAT + north / METRES_PER_DEGREE,
];
const rect = (w: number, s: number, e: number, n: number): Polygon => ({
  type: "Polygon",
  coordinates: [[at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)]],
});
const store: Store = {
  id: "a",
  name: "Store A",
  chain: "Chain",
  ticker: "EX1",
  state: "OH",
  lat: LAT,
  lon: LON,
  source: "manual",
  addedAt: "2026-12-01T00:00:00Z",
  lot: {
    polygon: rect(-10, -10, 50, 10),
    areaSqm: 1200,
    source: "manual",
    date: "2026-12-01",
    needsCheck: false,
  },
};
const ref = { watchlistId: "w", storeId: "a" };

function image(
  date: string,
  resolutionM: number,
  release: number,
  collection = "Vivid",
): ImageryCandidate {
  return {
    id: `wayback:${release}:z20`,
    kind: "esri-wayback",
    label: `v${release}`,
    capturedAt: date,
    dateSource: "esri-wayback-metadata",
    publishedAt: `${release}-01-01`,
    resolutionM,
    zoom: 20,
    attribution: "test",
    esri: {
      ...emptyImageryMetadata("esri", 20),
      available: true,
      capturedAt: date,
      source: "Vantor",
      collection,
      resolutionM,
    },
    wayback: { release, publishedAt: `${release}-01-01` },
  };
}
const IMAGES = [
  image("2024-06-01", 0.15, 2025),
  // The same pass filed under another collection name and version.
  image("2024-06-01", 0.3, 2024, "Metro"),
  image("2021-04-10", 0.12, 2022),
  image("2018-08-20", 0.45, 2019),
];
const COUNTS: Record<number, number> = { 2025: 9, 2022: 6, 2019: 3 };
const HALL: OsmSurroundings = {
  parking: [],
  shops: [],
  retrievedOn: "2026-12-22",
  buildings: [
    {
      osm: "way/1",
      tags: { building: "retail" },
      geometry: rect(-60, 20, -20, 60),
    },
  ],
};

/** `n` vehicles 3 m apart east of the store, scores 0.2, 0.4 and 0.6. */
function queueWith(overrides: Partial<ScanDeps> = {}): ScanQueue {
  let release = 0;
  const thresholds = sweepThresholds(0.3);
  return new ScanQueue({
    discover: async () => IMAGES,
    modelId: () => "fake@1",
    surroundings: async () => HALL,
    capture: async (candidate) => {
      release = candidate.wayback!.release;
      return {
        rgba: new Uint8Array(4),
        width: 1,
        height: 1,
        originLon: 0,
        originLat: 0,
        lonSpan: 0,
        latSpan: 0,
        zoom: 20,
        validTileCount: 4,
        tileCount: 4,
      };
    },
    sweep: async () => ({
      thresholds,
      standard: 0.3,
      vehicles: Array.from({ length: COUNTS[release] ?? 0 }, (_, i) => {
        const score = 0.2 + (i % 3) * 0.2;
        const kept = [0, 0, 0];
        thresholds.forEach((t, k) => {
          if (score >= t) kept[k >> 5] = (kept[k >> 5] | (1 << (k & 31))) >>> 0;
        });
        const [lon, lat] = at(i * 3, 0);
        return { lon, lat, score, kept, corners: [] };
      }),
    }),
    ...overrides,
  });
}
const series = (of: Store = store, model = "fake@1"): SeriesScene[] =>
  readSeries("w", of, model);
const countOf = (scene: ReturnType<typeof series>[number]): number =>
  scene.counts![scene.thresholds!.indexOf(0.3)];

const state = (...entries: DatedImagery[]): void => {
  datedImagery = entries;
  settingsVersion++;
};

beforeEach(() => {
  state();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  db = openDatabase(":memory:");
  insertWatchlist(
    { id: "w", name: "W", createdAt: "", updatedAt: "", synthetic: false },
    [store],
  );
});

describe("image series scan", () => {
  it("counts every distinct image once, newest first", async () => {
    const queue = queueWith();
    const events: ScanProgress[] = [];
    queue.onProgress((p) => events.push(p));
    const end = await queue.start("w", store).ended;
    expect(end).toMatchObject({ state: "done", done: 3, total: 3, failed: 0 });
    expect(events[0].state).toBe("discovering");
    const scenes = series();
    expect(scenes.map((s) => s.image.capturedAt)).toEqual([
      "2024-06-01",
      "2021-04-10",
      "2018-08-20",
    ]);
    // The sharper copy of the shared pass; at 0.3 two of three vehicles.
    expect(scenes[0].image.resolutionM).toBe(0.15);
    expect(scenes.map(countOf)).toEqual([6, 4, 2]);
    expect(scenes[0]).toMatchObject({
      model: "fake@1",
      roofMask: "OSM buildings",
      tileCoverage: 1,
      edgeM: 3,
      outline: { kind: "current", areaSqm: 1200 },
    });
    expect(scenes[0].edgeLow).toHaveLength(scenes[0].thresholds!.length);
    expect(scenes.some((s) => s.stale)).toBe(false);
  });

  const silent: Partial<ScanDeps> = {
    surroundings: async () => {
      throw new Error("OSM_UNAVAILABLE: no server answered.");
    },
  };

  it("keeps what the pixels say about snow and cloud, and nothing for an empty capture", async () => {
    await queueWith().start("w", store).ended;
    expect(series().every((scene) => scene.quality == null)).toBe(true);
    const white = queueWith({
      capture: async () => ({
        rgba: new Uint8Array([250, 250, 250, 255]),
        width: 1,
        height: 1,
        originLon: 0,
        originLat: 0,
        lonSpan: 0,
        latSpan: 0,
        zoom: 20,
        validTileCount: 4,
        tileCount: 4,
      }),
    });
    await white.start("w", store, { redo: true }).ended;
    expect(series()[0].quality).toMatchObject({ white: 1, dark: 0 });
  });

  it("counts without the map and masks the roofs later, without the detector", async () => {
    // Its roof covers the vehicles from 12 m east of the store on.
    const [hall] = HALL.buildings;
    const near = { ...hall, geometry: rect(10, -10, 60, 10) };
    const surroundings = async (): Promise<OsmSurroundings> => ({
      ...HALL,
      buildings: [near],
    });
    await queueWith({ surroundings }).start("w", store).ended;
    const masked = series();
    db.exec("DELETE FROM scenes; DELETE FROM image_series");

    const end = await queueWith(silent).start("w", store).ended;
    expect(end).toMatchObject({ state: "done", done: 3, failed: 0 });
    expect(series().map(countOf)).toEqual([6, 4, 2]);
    expect(series().every((s) => s.roofMask === null)).toBe(true);
    expect(series().some((s) => s.noBuildings)).toBe(false);

    const deps = { discover: vi.fn(), capture: vi.fn(), sweep: vi.fn() };
    const later = queueWith({ ...deps, surroundings });
    const caughtUp = await later.start("w", store, { keys: [] }).ended;
    expect(caughtUp).toMatchObject({ state: "done", total: 0 });
    for (const dep of Object.values(deps)) expect(dep).not.toHaveBeenCalled();
    const without = (s: SeriesScene): object => ({ ...s, scannedAt: "" });
    expect(series().map(without)).toEqual(masked.map(without));
    expect(countOf(series()[0])).toBeLessThan(6);
  });

  it("does not ask the map again right after it was silent", async () => {
    const surroundings = vi.fn(async () => HALL);
    const queue = queueWith({ surroundings });
    await queue.start("w", store, { withoutMap: true }).ended;
    expect(surroundings).not.toHaveBeenCalled();
    expect(series().map(countOf)).toEqual([6, 4, 2]);
  });

  it("remembers that the map has no building there", async () => {
    await queueWith({
      surroundings: async () => ({ ...HALL, buildings: [] }),
    }).start("w", store).ended;
    expect(series()[0]).toMatchObject({ roofMask: null, noBuildings: true });
  });

  it("counts an image again whose stored vehicles are damaged", async () => {
    await queueWith(silent).start("w", store).ended;
    db.prepare("UPDATE scenes SET vehicles = x'00' WHERE scene_key = ?").run(
      "2024-06-01|maxar",
    );
    await queueWith().start("w", store).ended;
    expect(series().map(countOf)).toEqual([6, 4, 2]);
    expect(series().every((s) => s.roofMask)).toBe(true);
  });

  it("marks an older listing of the same picture", async () => {
    const twice = [
      image("2017-05-27", 0.15, 2025),
      image("2017-03-25", 0.15, 2025),
    ];
    await queueWith({ discover: async () => twice }).start("w", store).ended;
    expect(series().map((s) => s.duplicateOf ?? null)).toEqual([
      null,
      "2017-05-27|maxar",
    ]);
  });

  it("goes on past an image that fails and counts only that one next time", async () => {
    const good = queueWith();
    const capture: ScanDeps["capture"] = async (candidate) => {
      if (candidate.wayback!.release === 2022) throw new Error("unreachable");
      return { ...(await grey()), validTileCount: 4 };
    };
    const first = await queueWith({ capture }).start("w", store).ended;
    expect(first).toMatchObject({ state: "done", done: 3, failed: 1 });
    expect(listScenes(ref).find((s) => s.key.startsWith("2021"))).toMatchObject(
      { status: "failed", error: "unreachable" },
    );
    const again = await good.start("w", store).ended;
    expect(again).toMatchObject({ total: 1, failed: 0 });
  });

  it("fails an image without a single tile instead of counting zero", async () => {
    const queue = queueWith({ capture: async () => grey() });
    const end = await queue.start("w", store).ended;
    expect(end.failed).toBe(3);
    expect(series().every((s) => s.counts == null)).toBe(true);
  });

  it("keeps the old count when a recount fails", async () => {
    await queueWith().start("w", store).ended;
    const queue = queueWith({
      modelId: () => "fake@2",
      capture: async () => grey(),
    });
    const end = await queue.start("w", store).ended;
    expect(end).toMatchObject({ total: 3, failed: 3 });
    const [scene] = series(store, "fake@2");
    expect(countOf(scene)).toBe(6);
    expect(scene.stale).toBe(true);
  });

  it("stops when cancelled and resumes from there", async () => {
    let captures = 0;
    const queue: ScanQueue = queueWith({
      capture: async () => {
        if (++captures === 2) queue.cancel(ref);
        return { ...(await grey()), validTileCount: 4 };
      },
    });
    const end = await queue.start("w", store).ended;
    expect(end).toMatchObject({ state: "cancelled", done: 1 });
    expect(await queueWith().start("w", store).ended).toMatchObject({
      state: "done",
      total: 2,
    });
  });

  it("ends at once when cancelled during a request that never answers", async () => {
    const never = (): Promise<never> => new Promise(() => undefined);
    for (const stuck of [
      { discover: never },
      { surroundings: never },
      { capture: never },
      { sweep: never },
    ]) {
      const queue = queueWith(stuck);
      const { ended } = queue.start("w", store);
      await new Promise((resolve) => setTimeout(resolve, 5));
      queue.cancel(ref);
      expect((await ended).state).toBe("cancelled");
    }
  });

  it("refuses a second scan of the store and one without a model", async () => {
    const queue = queueWith();
    const { ended } = queue.start("w", store);
    expect(() => queue.start("w", store)).toThrow(/^SCAN_BUSY/);
    await ended;
    expect(() => queueWith({ modelId: () => null }).start("w", store)).toThrow(
      /^SCAN_NEEDS_MODEL/,
    );
  });

  it("ends a waiting scan that is cancelled", async () => {
    const queue = queueWith();
    const first = queue.start("w", store);
    const second = queue.start("w", { ...store, id: "b" });
    // Nobody is told about scans of a deleted watchlist.
    const told = vi.fn();
    queue.onProgress(told);
    queue.cancelWatchlist("w");
    expect((await second.ended).state).toBe("cancelled");
    expect((await first.ended).state).toBe("cancelled");
    expect(told).not.toHaveBeenCalled();
    expect(queue.progress(ref)).toBeNull();
  });

  it("reports an empty archive with a code", async () => {
    const end = await queueWith({ discover: async () => [] }).start("w", store)
      .ended;
    expect(end).toMatchObject({
      state: "failed",
      error: expect.stringMatching(/^SCAN_NO_IMAGES/),
    });
  });

  it("counts the image the map shows without looking up the archive", async () => {
    const discover = vi.fn(async () => IMAGES);
    const queue = queueWith({ discover });
    await queue.start("w", store, {
      keys: ["2021-04-10|maxar"],
      images: [IMAGES[2]],
    }).ended;
    expect(discover).not.toHaveBeenCalled();
    expect(listScenes(ref).map((s) => s.status)).toEqual(["done"]);
    // One not known yet needs the lookup.
    await queue.start("w", store, { keys: ["2018-08-20|maxar"] }).ended;
    expect(discover).toHaveBeenCalledTimes(1);
  });

  it("drops the images of a store that moved", async () => {
    await queueWith().start("w", store).ended;
    writeSceneReview(ref, "2021-04-10|maxar", {
      excluded: "snow",
      reviewedAt: "2026-12-08T10:00:00Z",
    });
    const moved = { ...store, lat: LAT + 0.0005 };
    await queueWith({ discover: async () => IMAGES.slice(3) }).start("w", moved)
      .ended;
    expect(listScenes(ref).map((s) => s.key)).toEqual(["2018-08-20|maxar"]);
  });
});

describe("images of several sources", () => {
  const naip = (date: string, resolutionM = 0.3): ImageryCandidate => ({
    id: `naip:m_${date}`,
    kind: "naip",
    label: "NAIP",
    capturedAt: date,
    dateSource: "usgs-catalogue",
    publishedAt: null,
    resolutionM,
    zoom: 19,
    attribution: "USGS",
    naip: { objectId: 1, name: "m_1", state: "OH", vendor: null },
  });
  /** What Esri holds of the same survey. */
  const esriNaip = (date: string): ImageryCandidate => {
    const base = image(date, 0.6, 2024);
    return { ...base, esri: { ...base.esri!, source: "USDA FSA" } };
  };
  const entry: DatedImagery = {
    url: "https://wms.example.test/{z}/{x}/{y}?t={time}",
    capturedAt: "2024-06-01",
    name: "Bought",
    vendor: "Maxar",
    sourceClass: "satellite",
    resolutionM: 0.15,
    licence: "contract",
    countingAllowed: true,
    addedAt: "2026-12-23T00:00:00.000Z",
  };
  const own = ownImageCandidate(entry, LAT);
  const capture = vi.fn<ScanDeps["capture"]>(async () => ({
    ...(await grey()),
    validTileCount: 4,
  }));
  const scan = (...found: ImageryCandidate[]): Promise<ScanProgress> => {
    capture.mockClear();
    return queueWith({ capture, discover: async () => found }).start("w", store)
      .ended;
  };
  const kinds = (): string[] => series().map((s) => s.image.kind);

  it("counts a flight anew on the cleared copy instead of relabelling it", async () => {
    await scan(esriNaip("2023-05-21"));
    expect(kinds()).toEqual(["esri-wayback"]);
    await scan(naip("2023-05-21"));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][0].kind).toBe("naip");
    expect(kinds()).toEqual(["naip"]);
    // Neither a second time nor back to Esri's copy.
    await scan(naip("2023-05-21"));
    await scan(esriNaip("2023-05-21"));
    expect(capture).not.toHaveBeenCalled();
    expect(kinds()).toEqual(["naip"]);
  });

  it("keeps the old copy with its count while the new one fails", async () => {
    await scan(esriNaip("2023-05-21"));
    const failing = queueWith({
      capture: async () => grey(),
      discover: async () => [naip("2023-05-21")],
    });
    expect((await failing.start("w", store).ended).failed).toBe(1);
    expect(kinds()).toEqual(["esri-wayback"]);
    expect(series()[0].status).toBe("done");
  });

  it("marks a flight stored before under Esri's own date as a repeat", async () => {
    await scan(esriNaip("2023-06-30"));
    await scan(naip("2023-05-21"));
    expect(series().map((s) => [s.image.kind, s.duplicateOf ?? null])).toEqual([
      ["esri-wayback", "2023-05-21|naip"],
      ["naip", null],
    ]);
  });

  it("never captures an own image that may not be counted", async () => {
    const shown = { ...own, own: { ...own.own!, countingAllowed: false } };
    await scan(shown, image("2021-04-10", 0.12, 2022));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(kinds()).toEqual(["esri-wayback"]);
  });

  it("follows the settings: no permission, no count; no entry, no image", async () => {
    state(entry);
    await scan(own);
    expect(series()[0].counts).toBeDefined();
    state({ ...entry, countingAllowed: false });
    expect(series()[0]).toMatchObject({ status: "queued" });
    expect(series()[0].counts).toBeUndefined();
    expect(readSceneBoxes("w", store, series()[0].key)).toBeNull();
    state();
    // Even counts derived meanwhile for another outline are complete.
    const lot = { ...store.lot!, polygon: rect(-1, -5, 4, 5) };
    expect(series({ ...store, lot })).toEqual([]);
    state(entry);
    expect(series({ ...store, lot })[0].counts).toBeDefined();
  });

  it("returns to the archive's copy once the own entry is gone", async () => {
    state(entry);
    await scan(own);
    await scan(IMAGES[0]);
    expect(capture).not.toHaveBeenCalled();
    state();
    await scan(IMAGES[0]);
    expect(kinds()).toEqual(["esri-wayback"]);
  });
});

describe("reading the series", () => {
  it("follows the outline, its periods and the review at once", async () => {
    await queueWith().start("w", store).ended;
    const small = rect(-1, -5, 4, 5);
    const withPeriod: Store = {
      ...store,
      boundaryPeriods: [
        { until: "2022-01-01", polygon: small, areaSqm: 50, createdAt: "" },
      ],
    };
    const [newest, middle] = series(withPeriod);
    expect(countOf(newest)).toBe(6);
    expect(middle.outline).toEqual({
      kind: "period",
      until: "2022-01-01",
      areaSqm: 50,
    });
    expect(middle.counts![0]).toBe(2);

    writeSceneReview(ref, newest.key, {
      excluded: "snow",
      reviewedAt: "2026-12-08T10:00:00Z",
    });
    expect(series(withPeriod)[0].review?.excluded).toBe("snow");
  });

  it("derives a store's counts once, until its images or outline change", async () => {
    await queueWith().start("w", store).ended;
    expect(series().map(countOf)).toEqual([6, 4, 2]);
    // What is stored is what is read; another detector only reads it again.
    const key = db.prepare("SELECT data FROM lot_counts").pluck();
    const stored = JSON.parse(key.get() as string) as Record<
      string,
      { counts: number[] }
    >;
    stored["2024-06-01|maxar"].counts.fill(5);
    db.prepare("UPDATE lot_counts SET data = ?").run(JSON.stringify(stored));
    expect(series(store, "fake@2").map(countOf)).toEqual([5, 4, 2]);

    const lot = { ...store.lot!, polygon: rect(-1, -5, 4, 5) };
    expect(series({ ...store, lot }).map(countOf)).toEqual([1, 1, 1]);
    series();
    await queueWith().start("w", store, { redo: true }).ended;
    expect(db.prepare("SELECT * FROM lot_counts").all()).toEqual([]);
    expect(series().map(countOf)).toEqual([6, 4, 2]);
  });

  it("reuses the vehicles of an estimated area for the outline after it", async () => {
    const estimated: Store = {
      ...store,
      lot: { ...store.lot!, source: "estimated", needsCheck: true },
    };
    await queueWith().start("w", estimated).ended;
    const [before] = series(estimated);
    expect(before.outline).toEqual({ kind: "estimated" });
    expect(countOf(before)).toBe(6);
    const drawn: Store = {
      ...store,
      lot: { ...store.lot!, source: "manual", polygon: rect(-1, -5, 4, 5) },
    };
    const [after] = series(drawn);
    expect(after.stale).toBeUndefined();
    expect(countOf(after)).toBe(1);
    expect(after.outline).toMatchObject({ kind: "current" });
  });

  it("marks counts as stale once the lot outgrows the capture", async () => {
    await queueWith().start("w", store).ended;
    const grown = {
      ...store,
      lot: { ...store.lot!, polygon: rect(-10, -200, 50, 10) },
    };
    expect(series(grown).every((s) => s.stale)).toBe(true);
  });

  it("serves one image's vehicles on the lot for the map", async () => {
    await queueWith().start("w", store).ended;
    const boxes = readSceneBoxes("w", store, "2024-06-01|maxar")!;
    expect(boxes.threshold).toBe(0.3);
    expect(boxes.boxes).toHaveLength(9);
    expect(readSceneBoxes("w", store, "2000-01-01|maxar")).toBeNull();
  });
});

/** A capture of which no tile loaded. */
async function grey(): Promise<Awaited<ReturnType<ScanDeps["capture"]>>> {
  return {
    rgba: new Uint8Array(4),
    width: 1,
    height: 1,
    originLon: 0,
    originLat: 0,
    lonSpan: 0,
    latSpan: 0,
    zoom: 20,
    validTileCount: 0,
    tileCount: 4,
  };
}
