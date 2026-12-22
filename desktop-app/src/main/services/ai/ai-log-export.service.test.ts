import { describe, expect, it, vi } from "vitest";
import type { AiLogDetail } from "@shared/ai-log";

vi.mock("electron", () => ({ app: {}, dialog: {} }));
vi.mock("../../db/ai-log.repo", () => ({ allAiLogEntries: () => [] }));

import {
  AI_LOG_CSV_COLUMNS,
  aiLogCsv,
  aiLogFileName,
  aiLogJson,
} from "./ai-log-export.service";

const ENTRY: AiLogDetail = {
  id: 7,
  at: "2026-12-01T10:00:00.000Z",
  feature: "llm:stream",
  provider: "openai",
  model: "gpt-alias",
  resolvedModel: "gpt-alias-2026-10-01",
  endpointHost: "api.openai.com",
  local: false,
  status: "ok",
  durationMs: 1234,
  requestChars: 40,
  responseChars: 20,
  inputTokens: 300,
  outputTokens: 20,
  promptId: "watchlistChat@1",
  promptHash: "0123456789abcdef",
  request: 'system: rules\nuser: "facts"; more',
  response: '=HYPERLINK("x")',
};

describe("AI record book CSV export", () => {
  it("writes one header and one row per entry with every field", () => {
    const csv = aiLogCsv([ENTRY]);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines[0]).toBe(AI_LOG_CSV_COLUMNS.join(";"));
    // Every field of an entry has a column.
    for (const key of Object.keys(ENTRY))
      expect(AI_LOG_CSV_COLUMNS).toContain(key);
    expect(csv).toContain(
      "7;2026-12-01T10:00:00.000Z;llm:stream;openai;gpt-alias;gpt-alias-2026-10-01;api.openai.com;false;ok;1234;40;20;300;20;;watchlistChat@1;0123456789abcdef;;",
    );
  });

  it("quotes line breaks and separators and neutralises formulas", () => {
    const csv = aiLogCsv([ENTRY]);
    expect(csv).toContain('"system: rules\nuser: ""facts""; more"');
    // A leading "=" would run as a formula in a spreadsheet.
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it("names the file after the day and the format", () => {
    const now = new Date("2026-12-14T08:00:00Z");
    expect(aiLogFileName(now)).toBe("ai-record-book-2026-12-14.json");
    expect(aiLogFileName(now, "csv")).toBe("ai-record-book-2026-12-14.csv");
  });

  it("keeps the JSON export's document shape", () => {
    const doc = JSON.parse(
      aiLogJson([ENTRY], new Date("2026-12-14T08:00:00Z"), "1.0.0"),
    ) as { kind: string; entries: AiLogDetail[]; appVersion: string };
    expect(doc.kind).toBe("grocery-lot-occupancy/ai-record-book");
    expect(doc.appVersion).toBe("1.0.0");
    expect(doc.entries).toEqual([ENTRY]);
  });
});
