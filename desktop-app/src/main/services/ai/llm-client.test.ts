import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiLogDetail } from "@shared/ai-log";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en", imageryProvider: "esri" } as Settings,
  apiKey: null as string | null,
}));

vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => mocks.apiKey,
}));
// The machine-wide AI policy (another module) allows everything here.
vi.mock("../core/policy.service", () => ({
  assertAiEndpointAllowed: () => {},
}));

import {
  chatCompleteStream,
  LLM_TRUNCATED,
  REASONING_HEADROOM_TOKENS,
  REASONING_RETRY_TOKENS,
} from "./llm-client";
import { configureAiLog } from "./ai-log.service";

const fetchMock = vi.fn<typeof fetch>();
let logged: Array<Omit<AiLogDetail, "id">> = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sse(events: unknown[]): Response {
  const body = events
    .map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`)
    .join("");
  return new Response(body, { status: 200 });
}

function sentBody(call = 0): Record<string, unknown> {
  return JSON.parse(String(fetchMock.mock.calls[call][1]?.body)) as Record<
    string,
    unknown
  >;
}

async function drain(
  stream: AsyncGenerator<string, { model: string }, unknown>,
): Promise<{ text: string; model: string }> {
  let text = "";
  for (;;) {
    const step = await stream.next();
    if (step.done) return { text, model: step.value.model };
    text += step.value;
  }
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  logged = [];
  configureAiLog((entry) => logged.push(entry));
  mocks.apiKey = "sk-test";
});

afterEach(() => {
  configureAiLog(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const QUESTION = [{ role: "user" as const, content: "q" }];
const TEXT = sse([{ choices: [{ delta: { content: "ok" } }] }, "[DONE]"]);

function use(
  provider: NonNullable<Settings["llm"]>["provider"],
  model: string,
  baseUrl?: string,
): void {
  mocks.settings = {
    language: "en",
    imageryProvider: "esri",
    llm: { provider, model, ...(baseUrl ? { baseUrl } : {}) },
  };
}

describe("OpenAI", () => {
  beforeEach(() => use("openai", "gpt-alias"));

  it("asks once more after 429 and 503, and not a third time", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({ error: "busy" }, 429))
      .mockResolvedValueOnce(json({ error: "busy" }, 503));
    const done = drain(chatCompleteStream(QUESTION)).catch(
      (error: unknown) => error,
    );
    await vi.runAllTimersAsync();
    expect((await done) as Error).toMatchObject({
      message: expect.stringMatching(/^LLM 503/) as string,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("passes the abort signal on and files the request as aborted", async () => {
    const controller = new AbortController();
    let seen: AbortSignal | null | undefined;
    fetchMock.mockImplementationOnce((_url, init) => {
      seen = init?.signal;
      controller.abort();
      return Promise.reject(
        new DOMException("The operation was aborted.", "AbortError"),
      );
    });
    await expect(
      drain(chatCompleteStream(QUESTION, controller.signal)),
    ).rejects.toThrow();
    expect(seen?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logged[0].status).toBe("aborted");
  });

  it("sends the limit under the name OpenAI takes, with room to reason", async () => {
    fetchMock.mockResolvedValueOnce(TEXT.clone());
    await drain(chatCompleteStream(QUESTION, undefined, 50));
    expect(sentBody().max_completion_tokens).toBe(
      50 + REASONING_HEADROOM_TOKENS,
    );
    expect(sentBody()).not.toHaveProperty("max_tokens");
    expect(sentBody()).not.toHaveProperty("temperature");
  });

  it("ends an answer with an error when the stream reports one", async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        { choices: [{ delta: { content: "Dr" } }] },
        { error: { message: "rate limited" } },
      ]),
    );
    await expect(drain(chatCompleteStream(QUESTION))).rejects.toThrow(
      /rate limited/,
    );
  });

  it("reads usage and model from a stream and returns the model", async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        {
          model: "gpt-alias-2026-10-01",
          choices: [{ delta: { content: "He" } }],
        },
        {
          model: "gpt-alias-2026-10-01",
          choices: [{ delta: { content: "y" } }],
        },
        { choices: [], usage: { prompt_tokens: 300, completion_tokens: 2 } },
        "[DONE]",
      ]),
    );
    const result = await drain(
      chatCompleteStream([{ role: "user", content: "q" }], undefined, 50, {
        promptId: "watchlistChat@1",
      }),
    );
    expect(result).toEqual({ text: "Hey", model: "gpt-alias-2026-10-01" });
    expect(sentBody().stream_options).toEqual({ include_usage: true });
    expect(logged[0]).toMatchObject({
      inputTokens: 300,
      outputTokens: 2,
      resolvedModel: "gpt-alias-2026-10-01",
      promptId: "watchlistChat@1",
    });
  });
});

describe("local and custom servers", () => {
  it("get the exact limit as max_tokens", async () => {
    use("custom", "m", "https://llm.example/v1");
    fetchMock.mockResolvedValueOnce(TEXT.clone());
    await drain(chatCompleteStream(QUESTION, undefined, 50));
    expect(sentBody().max_tokens).toBe(50);
  });

  it("fall back to the configured model when none is reported", async () => {
    use("local", "qwen3:1.7b");
    fetchMock.mockResolvedValueOnce(TEXT.clone());
    const { model } = await drain(chatCompleteStream(QUESTION));
    expect(model).toBe("qwen3:1.7b");
    expect(logged.at(-1)).not.toHaveProperty("resolvedModel");
  });
});

describe("Claude", () => {
  const cutOff = [
    { type: "content_block_start", content_block: { type: "thinking" } },
    { type: "message_delta", delta: { stop_reason: "max_tokens" } },
  ];
  const written = [
    { type: "content_block_delta", delta: { text: "Three." } },
    { type: "message_delta", delta: { stop_reason: "end_turn" } },
  ];
  beforeEach(() => use("claude", "claude-alias"));

  it("asks again with more room when cut off before the first character", async () => {
    fetchMock
      .mockResolvedValueOnce(sse(cutOff))
      .mockResolvedValueOnce(sse(written));
    const { text } = await drain(chatCompleteStream(QUESTION, undefined, 100));
    expect(text).toBe("Three.");
    expect(sentBody(0).max_tokens).toBe(100 + REASONING_HEADROOM_TOKENS);
    expect(sentBody(1).max_tokens).toBe(
      100 + REASONING_HEADROOM_TOKENS + REASONING_RETRY_TOKENS,
    );
  });

  it("ends with an error when it is cut off twice without text", async () => {
    fetchMock.mockImplementation(async () => sse(cutOff));
    await expect(
      drain(chatCompleteStream(QUESTION, undefined, 100)),
    ).rejects.toThrow(LLM_TRUNCATED);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports a refusal and an overloaded server instead of a short answer", async () => {
    fetchMock.mockResolvedValueOnce(
      sse([{ type: "message_delta", delta: { stop_reason: "refusal" } }]),
    );
    await expect(drain(chatCompleteStream(QUESTION))).rejects.toThrow(
      "declined",
    );
    fetchMock.mockResolvedValueOnce(
      sse([written[0], { type: "error", error: { message: "Overloaded" } }]),
    );
    await expect(drain(chatCompleteStream(QUESTION))).rejects.toThrow(
      /Overloaded/,
    );
  });

  it("repeats a request Anthropic answered with 529 (overloaded)", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({ type: "error" }, 529))
      .mockResolvedValueOnce(sse(written));
    const done = drain(chatCompleteStream(QUESTION));
    await vi.runAllTimersAsync();
    expect((await done).text).toBe("Three.");
  });

  it("keeps a plain system string without a stable prefix", async () => {
    fetchMock.mockResolvedValueOnce(sse(written));
    await drain(
      chatCompleteStream([{ role: "system", content: "rules" }, ...QUESTION]),
    );
    expect(sentBody().system).toBe("rules");
    expect(sentBody().messages).toEqual(QUESTION);
  });

  it("reads model and usage from the stream events", async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        {
          type: "message_start",
          message: {
            model: "claude-alias-snapshot",
            usage: {
              input_tokens: 10,
              cache_creation_input_tokens: 2000,
              cache_read_input_tokens: 0,
              output_tokens: 1,
            },
          },
        },
        {
          type: "content_block_delta",
          delta: { type: "text_delta", text: "Hi" },
        },
        {
          type: "message_delta",
          delta: { stop_reason: "end_turn" },
          usage: { output_tokens: 7 },
        },
        { type: "message_stop" },
      ]),
    );
    const result = await drain(
      chatCompleteStream(
        [
          { role: "system", content: "stable|rest" },
          { role: "user", content: "q" },
        ],
        undefined,
        100,
        { cachePrefixChars: 6 },
      ),
    );
    expect(result).toEqual({ text: "Hi", model: "claude-alias-snapshot" });
    expect((sentBody().system as unknown[])[0]).toMatchObject({
      cache_control: { type: "ephemeral" },
    });
    expect(logged[0]).toMatchObject({
      inputTokens: 2010,
      outputTokens: 7,
      resolvedModel: "claude-alias-snapshot",
    });
  });
});

describe("a picture with the question", () => {
  const SHOWN = [
    {
      role: "user" as const,
      content: "What is this?",
      image: { mediaType: "image/jpeg" as const, base64: "QUJD" },
    },
  ];

  it("goes to an OpenAI-compatible server as a data URL", async () => {
    use("local", "vision-model");
    fetchMock.mockResolvedValueOnce(TEXT.clone());
    await drain(chatCompleteStream(SHOWN));
    expect(sentBody().messages).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: "What is this?" },
          {
            type: "image_url",
            image_url: { url: "data:image/jpeg;base64,QUJD" },
          },
        ],
      },
    ]);
  });

  it("goes to Claude as an image block before the text", async () => {
    use("claude", "claude-test");
    fetchMock.mockResolvedValueOnce(
      sse([{ type: "content_block_delta", delta: { text: "snow" } }]),
    );
    await drain(chatCompleteStream(SHOWN, undefined, 40));
    expect(sentBody().messages).toEqual([
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: "image/jpeg", data: "QUJD" },
          },
          { type: "text", text: "What is this?" },
        ],
      },
    ]);
  });

  it("is noted in the record book by its size, never stored", async () => {
    use("local", "vision-model");
    fetchMock.mockResolvedValueOnce(TEXT.clone());
    await drain(chatCompleteStream(SHOWN));
    expect(JSON.stringify(logged)).not.toContain("QUJD");
    expect(JSON.stringify(logged)).toContain("[image, image/jpeg, 3 bytes]");
  });
});
