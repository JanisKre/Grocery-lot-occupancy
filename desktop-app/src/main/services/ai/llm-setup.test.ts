import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmCapabilities } from "@shared/llm-capabilities";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en", imageryProvider: "esri" } as Settings,
  apiKey: null as string | null,
  saved: [] as LlmCapabilities[],
}));

vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => mocks.apiKey,
  setLlmCapabilities: (capabilities: LlmCapabilities) => {
    mocks.saved.push(capabilities);
  },
}));
vi.mock("../core/policy.service", () => ({
  assertAiEndpointAllowed: () => {},
}));

import { HttpRequestError } from "../core/http.service";
import {
  classifyLlmError,
  detectLocalRuntimes,
  listLlmModels,
  llamaCppFacts,
  lmStudioFacts,
  ollamaFacts,
  probeLlmCapabilities,
  testLlmConnection,
} from "./llm-setup";

const fetchMock = vi.fn<typeof fetch>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("LLM setup helpers", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    mocks.settings = { language: "en", imageryProvider: "esri" };
    mocks.apiKey = null;
  });

  afterEach(() => vi.unstubAllGlobals());

  it("reports not_configured on first start without sending a request", async () => {
    const result = await testLlmConnection();
    expect(result).toMatchObject({ ok: false, code: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports ok for a working endpoint (same streaming path as the chat)", async () => {
    mocks.settings = {
      language: "en",
      imageryProvider: "esri",
      llm: { provider: "openai", model: "gpt-4.1-mini" },
    };
    mocks.apiKey = "sk-test";
    fetchMock.mockResolvedValueOnce(
      new Response(
        'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
        { status: 200 },
      ),
    );

    const result = await testLlmConnection();

    expect(result).toMatchObject({ ok: true, code: "ok" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test",
    );
  });

  it("classifies provider failures", () => {
    expect(classifyLlmError(new Error('LLM 401: {"error":"bad key"}'))).toBe(
      "auth",
    );
    expect(classifyLlmError(new Error("Claude 403: forbidden"))).toBe("auth");
    expect(classifyLlmError(new Error("LLM 404: model not found"))).toBe(
      "not_found",
    );
    expect(
      classifyLlmError(new Error('LLM 400: {"error":"model "x" not found"}')),
    ).toBe("not_found");
    expect(classifyLlmError(new Error("LLM 500: boom"))).toBe("error");
    expect(classifyLlmError(new TypeError("fetch failed"))).toBe("unreachable");
    expect(
      classifyLlmError(new HttpRequestError("timed out", { timedOut: true })),
    ).toBe("unreachable");
  });

  it("never sends a key to the local provider and stays on loopback", async () => {
    mocks.settings = {
      language: "en",
      imageryProvider: "esri",
      llm: { provider: "local", model: "llama3.2" },
    };
    mocks.apiKey = "sk-cloud-key";
    fetchMock.mockResolvedValueOnce(
      json({ data: [{ id: "qwen3:8b" }, { id: "llama3.2" }] }),
    );

    await expect(listLlmModels()).resolves.toEqual({
      models: [{ id: "llama3.2" }, { id: "qwen3:8b" }],
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:11434/v1/models");
    // No key, only the app's User-Agent.
    expect(Object.keys(init?.headers ?? {})).toEqual(["User-Agent"]);
  });

  it("refuses a local provider URL that points to another machine", async () => {
    mocks.settings = {
      language: "en",
      imageryProvider: "esri",
      llm: {
        provider: "local",
        model: "llama3.2",
        baseUrl: "http://192.168.1.20:11434/v1",
      },
    };
    await expect(listLlmModels()).rejects.toThrow(/localhost/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists models before one is chosen and hides non-chat OpenAI models", async () => {
    mocks.settings = {
      language: "en",
      imageryProvider: "esri",
      llm: { provider: "openai", model: "" },
    };
    mocks.apiKey = "sk-test";
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          { id: "gpt-4.1-mini" },
          { id: "text-embedding-3-small" },
          { id: "whisper-1" },
          { id: "gpt-4.1" },
        ],
      }),
    );

    await expect(listLlmModels()).resolves.toEqual({
      models: [{ id: "gpt-4.1" }, { id: "gpt-4.1-mini" }],
    });
  });

  it("reads the Anthropic model list with display names", async () => {
    mocks.settings = {
      language: "en",
      imageryProvider: "esri",
      llm: { provider: "claude", model: "" },
    };
    mocks.apiKey = "sk-ant";
    fetchMock.mockResolvedValueOnce(
      json({ data: [{ id: "claude-x", display_name: "Claude X" }] }),
    );

    await expect(listLlmModels()).resolves.toEqual({
      models: [{ id: "claude-x", label: "Claude X" }],
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/models?limit=100");
    expect((init?.headers as Record<string, string>)["x-api-key"]).toBe(
      "sk-ant",
    );
  });

  it("lists newest models first when the endpoint reports creation dates", async () => {
    mocks.settings = {
      language: "en",
      imageryProvider: "esri",
      llm: { provider: "custom", model: "", baseUrl: "https://llm.example/v1" },
    };
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          { id: "old", created: 100 },
          { id: "new", created: 300 },
          { id: "mid", created: 200 },
        ],
      }),
    );

    await expect(listLlmModels()).resolves.toEqual({
      models: [{ id: "new" }, { id: "mid" }, { id: "old" }],
    });
  });

  it("detects which local runtimes are running", async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.startsWith("http://localhost:1234/"))
        return Promise.resolve(json({ data: [{ id: "a" }, { id: "b" }] }));
      return Promise.reject(new TypeError("fetch failed"));
    });

    const status = await detectLocalRuntimes();

    expect(status).toEqual([
      {
        runtime: "ollama",
        baseUrl: "http://localhost:11434/v1",
        reachable: false,
      },
      {
        runtime: "lmstudio",
        baseUrl: "http://localhost:1234/v1",
        reachable: true,
        modelCount: 2,
      },
      {
        runtime: "llamacpp",
        baseUrl: "http://localhost:8080/v1",
        reachable: false,
      },
    ]);
    expect(
      fetchMock.mock.calls.every(([u]) =>
        String(u).startsWith("http://localhost:"),
      ),
    ).toBe(true);
  });
});

describe("the size of the model's context", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    mocks.saved = [];
    mocks.settings = {
      language: "en",
      imageryProvider: "esri",
      llm: { provider: "local", model: "qwen3:1.7b" },
    };
  });
  afterEach(() => vi.unstubAllGlobals());

  it("Ollama: num_ctx capped by the trained window, else its default", () => {
    expect(
      ollamaFacts({
        model_info: { "qwen3.context_length": 40_960 },
        parameters: "num_ctx 8192\nstop <|im_end|>",
      }),
    ).toEqual({ contextTokens: 8192 });
    expect(
      ollamaFacts({
        model_info: { "gemma3.context_length": 131_072 },
        modelfile: "FROM gemma3:4b",
      }),
    ).toEqual({ contextTokens: 4096 });
  });

  it("LM Studio: the loaded window, else the default below the maximum", () => {
    expect(lmStudioFacts({ max_context_length: 32_768 })).toEqual({
      contextTokens: 4096,
    });
    expect(
      lmStudioFacts({
        max_context_length: 32_768,
        loaded_context_length: 16_384,
      }),
    ).toEqual({ contextTokens: 16_384 });
    expect(lmStudioFacts({})).toEqual({});
  });

  it("llama.cpp: the window of one slot", () => {
    expect(
      llamaCppFacts({ default_generation_settings: { n_ctx: 8192 } }),
    ).toEqual({ contextTokens: 8192 });
    expect(llamaCppFacts({ total_slots: 1 })).toEqual({});
  });

  it("falls back to a default when a local server reports nothing", async () => {
    fetchMock.mockImplementation(async () => json({}, 404));
    await expect(probeLlmCapabilities()).resolves.toMatchObject({
      contextTokens: 4096,
      contextSource: "default",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("reads the window of a Claude model from the Models API", async () => {
    mocks.settings = {
      ...mocks.settings,
      llm: { provider: "claude", model: "claude-x" },
    };
    mocks.apiKey = "sk-test";
    fetchMock.mockResolvedValueOnce(json({ max_input_tokens: 1_000_000 }));
    await expect(probeLlmCapabilities()).resolves.toMatchObject({
      contextTokens: 1_000_000,
      contextSource: "reported",
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://api.anthropic.com/v1/models/claude-x",
    );
  });

  it("does not ask a custom endpoint for runtime metadata", async () => {
    mocks.settings = {
      ...mocks.settings,
      llm: {
        provider: "custom",
        model: "m",
        baseUrl: "https://llm.example/v1",
      },
    };
    await expect(probeLlmCapabilities()).resolves.toMatchObject({
      contextTokens: 8192,
      contextSource: "default",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is measured and saved with a passed connection test", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
        ),
      )
      .mockResolvedValueOnce(json({ model_info: {} }));
    await expect(testLlmConnection()).resolves.toMatchObject({
      ok: true,
      capabilities: { contextTokens: 4096 },
    });
    expect(mocks.saved).toHaveLength(1);
  });
});
