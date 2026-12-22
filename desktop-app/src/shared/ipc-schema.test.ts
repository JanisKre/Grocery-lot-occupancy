import { describe, expect, it } from "vitest";
import { IPC, IPC_PUSH, IPC_STREAM } from "./ipc-channels";
import {
  CLIPBOARD_TEXT_MAX_CHARS,
  LLM_STREAM_MAX_MESSAGES,
  LlmStreamEnvelopeSchema,
  ModelDownloadEnvelopeSchema,
  OllamaPullEnvelopeSchema,
  StreamCancelSchema,
  ipcRequest,
  ipcResponse,
  type IpcRequest,
} from "./ipc-schema";
import { STORE_NOTES_MAX_LENGTH } from "./types";

const accepts = (channel: keyof IpcRequest, value: unknown): boolean =>
  ipcRequest[channel].safeParse(value).success;

describe("channels", () => {
  it("have a request and a response schema each, and unique names", () => {
    const invoke = Object.values(IPC).sort();
    expect(Object.keys(ipcRequest).sort()).toEqual(invoke);
    expect(Object.keys(ipcResponse).sort()).toEqual(invoke);
    const all = [
      ...invoke,
      ...Object.values(IPC_PUSH),
      ...Object.values(IPC_STREAM),
    ];
    expect(new Set(all).size).toBe(all.length);
  });
});

const streamId = "550e8400-e29b-41d4-a716-446655440000";

describe("streaming envelopes", () => {
  const question = { role: "user", content: "How full is EX1?" };

  it("accept a question with and without an open watchlist", () => {
    for (const watchlistId of ["w1", null])
      expect(
        LlmStreamEnvelopeSchema.safeParse({
          streamId,
          req: { messages: [question], watchlistId },
        }).success,
      ).toBe(true);
  });

  it("reject no question, too many messages and other roles", () => {
    const request = (messages: unknown[]): boolean =>
      LlmStreamEnvelopeSchema.safeParse({
        streamId,
        req: { messages, watchlistId: null },
      }).success;
    expect(request([])).toBe(false);
    expect(request(Array(LLM_STREAM_MAX_MESSAGES + 1).fill(question))).toBe(
      false,
    );
    expect(request([{ role: "system", content: "x" }])).toBe(false);
  });

  it("reject invalid stream ids before a channel is built from them", () => {
    for (const bad of ["not-a-uuid", "llm:stream:../../settings"]) {
      expect(StreamCancelSchema.safeParse({ streamId: bad }).success).toBe(
        false,
      );
      expect(
        ModelDownloadEnvelopeSchema.safeParse({ streamId: bad }).success,
      ).toBe(false);
    }
    expect(ModelDownloadEnvelopeSchema.safeParse({ streamId }).success).toBe(
      true,
    );
  });

  it("only let Hugging Face GGUF references through to Ollama", () => {
    const pulls = (model: string): boolean =>
      OllamaPullEnvelopeSchema.safeParse({ streamId, model }).success;
    expect(pulls("hf.co/bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M")).toBe(
      true,
    );
    for (const model of [
      "llama3.2",
      "hf.co/owner/repo",
      "https://evil.example/model:Q4",
      "hf.co/owner/../repo:Q4",
    ])
      expect(pulls(model)).toBe(false);
  });
});

describe("stores", () => {
  const store = {
    name: "Kroger",
    chain: "Kroger",
    ticker: "kr",
    state: "OH",
    lat: 39.1,
    lon: -84.5,
    source: "manual",
  };
  const add = (extra: object): boolean =>
    accepts("stores:add", {
      watchlistId: "w1",
      stores: [{ ...store, ...extra }],
    });

  it("are added with a ticker in capitals", () => {
    const parsed = ipcRequest["stores:add"].parse({
      watchlistId: "w1",
      stores: [store],
    });
    expect(parsed.stores[0].ticker).toBe("KR");
  });

  it("are refused when synthetic, off the globe or too long", () => {
    expect(add({})).toBe(true);
    expect(add({ source: "synthetic" })).toBe(false);
    expect(add({ lat: 91 })).toBe(false);
    expect(add({ ticker: "NOT A TICKER" })).toBe(false);
    expect(add({ notes: "x".repeat(STORE_NOTES_MAX_LENGTH + 1) })).toBe(false);
    expect(accepts("stores:add", { watchlistId: "w1", stores: [] })).toBe(
      false,
    );
  });

  it("are changed by a patch that names only what a person may change", () => {
    const patch = (value: object): boolean =>
      accepts("stores:update", {
        watchlistId: "w1",
        storeId: "s1",
        patch: value,
      });
    expect(patch({ ownLot: null, notes: null })).toBe(true);
    expect(patch({ lotConfirmed: true })).toBe(true);
    expect(patch({ lotConfirmed: false })).toBe(false);
    expect(patch({ id: "s2" })).toBe(false);
    expect(patch({ source: "catalogue" })).toBe(false);
  });
});

describe("requests that cannot be undone", () => {
  it("need their literal", () => {
    expect(accepts("study:openHeldOut", { tickers: ["KR"] })).toBe(false);
    expect(
      accepts("study:openHeldOut", {
        tickers: ["KR"],
        confirm: "open-held-out-period",
      }),
    ).toBe(true);
    expect(accepts("data:resetAll", { confirm: true })).toBe(false);
    expect(accepts("backup:restore", undefined)).toBe(false);
    expect(accepts("aiLog:clear", {})).toBe(false);
  });
});

describe("other requests", () => {
  it("bound clipboard text and file paths", () => {
    const text = (length: number): boolean =>
      accepts("clipboard:writeText", { text: "x".repeat(length) });
    expect(text(0)).toBe(false);
    expect(text(CLIPBOARD_TEXT_MAX_CHARS)).toBe(true);
    expect(text(CLIPBOARD_TEXT_MAX_CHARS + 1)).toBe(false);
    expect(accepts("file:showExported", { path: "" })).toBe(false);
  });

  it("check Hugging Face repository ids and search input", () => {
    expect(accepts("hf:modelFiles", { repoId: "owner/repo-GGUF" })).toBe(true);
    expect(accepts("hf:modelFiles", { repoId: "../api/whoami" })).toBe(false);
    expect(
      accepts("hf:searchModels", { query: "x".repeat(101), sort: "trending" }),
    ).toBe(false);
  });

  it("know three languages", () => {
    for (const locale of ["en", "de", "fr"])
      expect(accepts("watchlists:importFile", { locale })).toBe(true);
    expect(accepts("watchlists:importFile", { locale: "../x" })).toBe(false);
  });

  it("change only the settings an update names", () => {
    const request = ipcRequest["settings:set"];
    expect(request.parse({ settings: { imageryProvider: "custom" } })).toEqual({
      settings: { imageryProvider: "custom" },
    });
    expect(request.safeParse({ settings: { language: "es" } }).success).toBe(
      false,
    );
    // Whether a key is stored is computed, never written.
    expect(
      request.safeParse({ settings: { hasPriceApiKey: true } }).success,
    ).toBe(false);
  });

  it("remove an AI key only for a known provider", () => {
    expect(accepts("settings:deleteLlmApiKey", { provider: "openai" })).toBe(
      true,
    );
    expect(accepts("settings:deleteLlmApiKey", { provider: "evil" })).toBe(
      false,
    );
  });
});
