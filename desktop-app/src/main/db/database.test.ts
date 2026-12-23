import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ dir: "" }));
vi.mock("electron", () => ({ app: { getPath: () => state.dir } }));

import type { PriceSeriesInfo, Store } from "@shared/types";
import {
  closeDb,
  databasePath,
  getDb,
  openDatabase,
  SCHEMA_VERSION,
} from "./database";
import {
  addFoundScenes,
  clearSeries,
  listSceneReviews,
  listScenes,
  readLotCounts,
  readSeriesHeader,
  saveScannedScene,
  sceneVehicles,
  storesWithImages,
  writeLotCounts,
  writeSceneReview,
  writeSeriesHeader,
} from "./image-series.repo";
import {
  deleteConversation,
  listConversations,
  loadConversation,
  saveConversation,
} from "./conversations.repo";
import { listOutcomes } from "./outcomes.repo";
import { listPriceSeries, readPrices, savePriceSeries } from "./prices.repo";
import {
  addStudyEvent,
  listStudyEvents,
  readAnnouncementPicks,
  tickersWith,
  writeAnnouncementPick,
} from "./study.repo";
import {
  deleteStores,
  deleteWatchlistRow,
  insertWatchlist,
  listWatchlistRows,
  putStores,
  readStore,
  readStores,
} from "./watchlists.repo";

const store = (id: string): Store => ({
  id,
  name: `Store ${id}`,
  chain: "Example",
  ticker: "EXA",
  state: "OH",
  lat: 40,
  lon: -83,
  source: "manual",
  addedAt: "2026-12-01T00:00:00.000Z",
});

const HEAD = {
  id: "w",
  name: "List",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  synthetic: false,
};
const REF = { watchlistId: "w", storeId: "a" };

const image = {
  id: "esri",
  kind: "esri" as const,
  label: "Esri",
  capturedAt: "2024-03-02",
  dateSource: "esri-metadata" as const,
  publishedAt: null,
  resolutionM: 0.3,
  zoom: 20,
  attribution: "Esri",
};

beforeEach(() => {
  state.dir = mkdtempSync(join(tmpdir(), "glo-db-"));
});
afterEach(() => {
  closeDb();
  rmSync(state.dir, { recursive: true, force: true });
});

describe("the database file", () => {
  it("creates the schema once and opens it again", () => {
    expect(getDb().pragma("user_version", { simple: true })).toBe(
      SCHEMA_VERSION,
    );
    closeDb();
    expect(() => getDb()).not.toThrow();
  });

  it("adds what is new to a file of version 1, 2 or 3 and keeps its data", () => {
    insertWatchlist(HEAD, [store("a")]);
    const withoutJump =
      "DROP TABLE outcomes; ALTER TABLE study_events DROP COLUMN jump";
    getDb().exec("DROP TABLE outcomes; PRAGMA user_version = 3");
    closeDb();
    expect(listOutcomes()).toEqual([]);
    getDb().exec(`${withoutJump}; PRAGMA user_version = 2`);
    closeDb();
    expect(listStudyEvents()).toEqual([]);
    getDb().exec(
      `${withoutJump}; DROP TABLE lot_counts; PRAGMA user_version = 1`,
    );
    closeDb();
    expect(readStores("w")).toHaveLength(1);
    writeLotCounts(REF, "outline", { k: { counts: [3, 2] } });
    expect(readLotCounts(REF, "outline")).toEqual({ k: { counts: [3, 2] } });
    expect(readLotCounts(REF, "another")).toBeNull();
    getDb().exec(`UPDATE lot_counts SET data = '{"k":{"counts":[-1]}}'`);
    expect(readLotCounts(REF, "outline")).toBeNull();
    expect(getDb().pragma("user_version", { simple: true })).toBe(
      SCHEMA_VERSION,
    );
  });

  it("refuses a file of a newer version and leaves it as it is", () => {
    const path = databasePath();
    const newer = new Database(path);
    newer.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    newer.close();
    expect(() => openDatabase(path)).toThrow(/newer than this app supports/);
  });
});

describe("watchlists and stores", () => {
  it("keeps stores in the order they were added, also after an update", () => {
    insertWatchlist(HEAD, [store("a"), store("b")]);
    putStores("w", [{ ...store("a"), name: "Renamed" }]);
    expect(readStores("w").map((s) => s.name)).toEqual(["Renamed", "Store b"]);
    expect(readStore("w", "b")?.name).toBe("Store b");
    expect(readStore("w", "missing")).toBeNull();
    expect(listWatchlistRows()).toMatchObject([{ id: "w", stores: 2 }]);
  });

  it("removes a store's images and reviews with it", () => {
    insertWatchlist(HEAD, [store("a"), store("b")]);
    addFoundScenes(REF, [{ key: "k", image, status: "queued" }]);
    writeSceneReview(REF, "k", { excluded: "snow", reviewedAt: "2026" });
    expect(storesWithImages("w")).toEqual(new Set(["a"]));
    deleteStores("w", ["a"]);
    expect(listScenes(REF)).toEqual([]);
    expect(listSceneReviews(REF).size).toBe(0);
    deleteWatchlistRow("w");
    expect(readStores("w")).toEqual([]);
  });
});

describe("image series", () => {
  beforeEach(() => insertWatchlist(HEAD, [store("a")]));

  it("keeps the count of an image that is found again", () => {
    writeSeriesHeader(REF, { lat: 40, lon: -83, discoveredAt: "2026-12-01" });
    addFoundScenes(REF, [{ key: "k", image, status: "queued" }]);
    saveScannedScene(
      REF,
      { key: "k", image, status: "done", model: "m" },
      Buffer.from("cars"),
    );
    addFoundScenes(REF, [
      { key: "k", image: { ...image, label: "New" }, status: "queued" },
    ]);
    expect(listScenes(REF)).toMatchObject([
      { status: "done", model: "m", image: { label: "New" } },
    ]);
    expect(sceneVehicles(REF).get("k")?.toString()).toBe("cars");
    expect(readSeriesHeader(REF)?.lat).toBe(40);
    clearSeries(REF);
    expect(listScenes(REF)).toEqual([]);
    expect(readSeriesHeader(REF)).toBeNull();
  });

  it("deletes a review that says nothing", () => {
    writeSceneReview(REF, "k", { handCount: 12, reviewedAt: "2026" });
    expect(listSceneReviews(REF).get("k")?.handCount).toBe(12);
    writeSceneReview(REF, "k", { note: "only a note", reviewedAt: "2026" });
    expect(listSceneReviews(REF).size).toBe(0);
  });
});

describe("the study record", () => {
  it("only ever grows", () => {
    addStudyEvent({
      kind: "held-out-opened",
      at: "2026-12-22T10:00:00.000Z",
      tickers: ["EXA"],
      appVersion: "1.0.0",
    });
    expect(() => getDb().prepare("DELETE FROM study_events").run()).toThrow(
      /append-only/,
    );
    expect(() =>
      getDb().prepare("UPDATE study_events SET tickers = '[]'").run(),
    ).toThrow(/append-only/);
    expect(listStudyEvents()).toHaveLength(1);
    expect(tickersWith("held-out-opened")).toEqual(new Set(["EXA"]));
    expect(tickersWith("first-pairing").size).toBe(0);
    const confirmed = {
      kind: "jump-confirmed" as const,
      at: "2026-12-22T11:00:00.000Z",
      tickers: ["EXA"],
      appVersion: "1.0.0",
      jump: { role: "chain" as const, day: "2024-03-04", percent: -31.5 },
    };
    addStudyEvent(confirmed);
    expect(listStudyEvents()[1]).toEqual(confirmed);
  });

  it("remembers a picked report and takes the choice back", () => {
    writeAnnouncementPick("EXA", "2024-03-31", "0001");
    expect(readAnnouncementPicks().get("EXA|2024-03-31")).toBe("0001");
    writeAnnouncementPick("EXA", "2024-03-31", null);
    expect(readAnnouncementPicks().size).toBe(0);
  });
});

describe("price series", () => {
  const info = (symbol: string, role: "chain" | "market"): PriceSeriesInfo => ({
    symbol,
    role,
    source: "file" as const,
    sourceName: "prices.csv",
    retrievedAt: "2026-12-22T10:00:00.000Z",
    hash: "x",
    adjusted: true,
    jumps: [],
    days: 1,
    from: "2024-01-02",
    to: "2024-01-02",
  });

  it("replaces a series as a whole and holds one market series", () => {
    savePriceSeries(info("EXA", "chain"), [["2024-01-02", 10]]);
    savePriceSeries(info("EXA", "chain"), [["2024-01-02", 11]]);
    savePriceSeries(info("MKA", "market"), [["2024-01-02", 100]]);
    savePriceSeries(info("MKB", "market"), [["2024-01-02", 200]]);
    expect(listPriceSeries().map((s) => s.symbol)).toEqual(["MKB", "EXA"]);
    const { chains, market } = readPrices();
    expect(chains.get("EXA")?.closes).toEqual([11]);
    expect(market?.symbol).toBe("MKB");
  });
});

describe("conversations", () => {
  it("stores, lists, loads and deletes them", () => {
    saveConversation({
      id: "c",
      name: "Fill",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      messages: [{ role: "user", content: "Hello" }],
    });
    expect(listConversations()).toMatchObject([{ id: "c", name: "Fill" }]);
    expect(loadConversation("c")?.messages).toHaveLength(1);
    deleteConversation("c");
    expect(loadConversation("c")).toBeNull();
  });
});
