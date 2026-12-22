import { tmpdir } from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type Database from "better-sqlite3";

vi.mock("electron", () => ({ app: { getPath: () => tmpdir() } }));

const state = vi.hoisted(() => ({ db: null as Database.Database | null }));
vi.mock("./database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./database")>()),
  getDb: () => state.db,
}));

import { openDatabase } from "./database";
import {
  allAiLogEntries,
  clearAiLog,
  getAiLogEntry,
  insertAiLogEntry,
  listAiLog,
  pruneAiLog,
  type NewAiLogEntry,
} from "./ai-log.repo";

function entry(at: string, patch: Partial<NewAiLogEntry> = {}): NewAiLogEntry {
  return {
    at,
    feature: "llm:stream",
    provider: "openai",
    model: "gpt-x",
    endpointHost: "api.openai.com",
    local: false,
    status: "ok",
    durationMs: 1200,
    requestChars: 10,
    responseChars: 5,
    request: "[user]\nhi",
    response: "hello",
    ...patch,
  };
}

const NO_LIMIT = { maxEntries: 100_000, maxDays: null };

describe("AI record book persistence", () => {
  beforeEach(() => {
    state.db = openDatabase(":memory:");
  });

  it("stores tokens, the reported model, and prompt", () => {
    insertAiLogEntry(
      entry("2026-12-01T10:00:00.000Z", {
        resolvedModel: "gpt-x-2026-10-01",
        inputTokens: 1200,
        outputTokens: 80,
        cachedInputTokens: 1024,
        promptId: "watchlistChat@1",
        promptHash: "0123456789abcdef",
      }),
      NO_LIMIT,
    );
    const [stored] = listAiLog().entries;
    expect(stored).toMatchObject({
      resolvedModel: "gpt-x-2026-10-01",
      inputTokens: 1200,
      outputTokens: 80,
      cachedInputTokens: 1024,
      promptId: "watchlistChat@1",
      promptHash: "0123456789abcdef",
    });
    expect(getAiLogEntry(stored.id)).toMatchObject({
      request: "[user]\nhi",
    });
    // The export carries the new fields too.
    expect(allAiLogEntries()[0]).toMatchObject({ inputTokens: 1200 });
  });

  it("keeps the newest entries up to the limit", () => {
    for (let i = 0; i < 5; i++) {
      insertAiLogEntry(entry(`2026-12-0${i + 1}T10:00:00.000Z`), {
        maxEntries: 3,
        maxDays: null,
      });
    }
    const { entries, total } = listAiLog();
    expect(total).toBe(3);
    expect(entries.map((e) => e.at.slice(0, 10))).toEqual([
      "2026-12-05",
      "2026-12-04",
      "2026-12-03",
    ]);
  });

  it("removes entries older than the age limit", () => {
    insertAiLogEntry(entry("2025-01-01T00:00:00.000Z"), NO_LIMIT);
    insertAiLogEntry(entry("2026-12-10T00:00:00.000Z"), NO_LIMIT);
    const removed = pruneAiLog(
      { maxEntries: 100, maxDays: 365 },
      new Date("2026-12-14T00:00:00.000Z"),
    );
    expect(removed).toBe(1);
    expect(listAiLog().entries.map((e) => e.at.slice(0, 4))).toEqual(["2026"]);
  });

  it("leaves one entry behind that says the book was cleared", () => {
    insertAiLogEntry(entry("2026-12-01T10:00:00.000Z"), NO_LIMIT);
    insertAiLogEntry(entry("2026-12-02T10:00:00.000Z"), NO_LIMIT);
    expect(clearAiLog(new Date("2026-12-14T09:00:00.000Z"))).toBe(2);
    const { entries, total } = listAiLog();
    expect(total).toBe(1);
    expect(entries[0]).toMatchObject({
      feature: "aiLog:clear",
      at: "2026-12-14T09:00:00.000Z",
    });
    expect(getAiLogEntry(entries[0].id)?.request).toMatch(/2 entries removed/);
  });
});
