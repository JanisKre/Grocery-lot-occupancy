import { afterEach, describe, expect, it } from "vitest";
import type { AiLogDetail } from "@shared/ai-log";
import {
  configureAiLog,
  promptHashOf,
  recordAiCall,
  withAiFeature,
  withAiPrompt,
} from "./ai-log.service";

let logged: Array<Omit<AiLogDetail, "id">> = [];

afterEach(() => configureAiLog(null));

function capture(enabled = true): void {
  logged = [];
  configureAiLog(
    (entry) => logged.push(entry),
    () => enabled,
  );
}

describe("recordAiCall", () => {
  it("files the feature and prompt of the surrounding context", async () => {
    capture();
    await withAiFeature("llm:stream", () =>
      withAiPrompt("watchlistChat@1", async () => {
        await Promise.resolve();
        recordAiCall({
          provider: "local",
          model: "gemma3:4b",
          baseUrl: "http://localhost:11434/v1",
          messages: [{ role: "user", content: "look" }],
          startedAt: Date.now(),
          response: "ok",
          usage: { inputTokens: 900, outputTokens: -1 },
        });
      }),
    );
    expect(logged[0]).toMatchObject({
      feature: "llm:stream",
      promptId: "watchlistChat@1",
      local: true,
      inputTokens: 900,
    });
    // A count the provider did not report sensibly is left out.
    expect(logged[0]).not.toHaveProperty("outputTokens");
    expect(logged[0]).not.toHaveProperty("promptHash"); // no system prompt
  });

  it("hashes the system prompt as sent", () => {
    const a = promptHashOf([{ role: "system", content: "rules v1" }]);
    const b = promptHashOf([{ role: "system", content: "rules v2" }]);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
  });

  it("writes nothing while switched off", () => {
    capture(false);
    recordAiCall({
      provider: "local",
      model: "m",
      baseUrl: "http://localhost:11434/v1",
      messages: [],
      startedAt: Date.now(),
    });
    expect(logged).toHaveLength(0);
  });
});
