import type { LlmProvider } from "@shared/types";
import {
  DEFAULT_LOCAL_BASE_URL,
  LLM_NOT_CONFIGURED,
  OFFICIAL_LLM_BASE_URLS,
  isLoopbackUrl,
  isSecureLlmBaseUrl,
} from "@shared/llm-config";
import { getLlmApiKey, getSettings } from "../core/settings.service";
import {
  assertStreamLineSize,
  fetchWithResilience,
  readErrorText,
} from "../core/http.service";
import { recordAiCall, type AiUsage } from "./ai-log.service";
import { assertAiEndpointAllowed } from "../core/policy.service";

/**
 * Provider-agnostic LLM client: provider resolution, token limits, streamed
 * answers from OpenAI-compatible endpoints and Claude. API keys come from
 * safeStorage; every request is written to the AI record book.
 */

/** One message as a provider takes it. */
export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
  /** A picture shown with a user message; the model must take images. */
  image?: LlmImage;
}

export interface LlmImage {
  mediaType: "image/jpeg" | "image/png";
  base64: string;
}

/**
 * The messages as the record book keeps them: text only. A picture is
 * noted by its size, never stored.
 */
function logged(
  messages: readonly LlmMessage[],
): Array<{ role: string; content: string }> {
  return messages.map(({ role, content, image }) => ({
    role,
    content: image
      ? `${content}\n[image, ${image.mediaType}, ${Math.round((image.base64.length * 3) / 4)} bytes]`
      : content,
  }));
}

/** A message in the OpenAI `chat/completions` form. */
function openAiMessage({ role, content, image }: LlmMessage): unknown {
  if (!image) return { role, content };
  return {
    role,
    content: [
      { type: "text", text: content },
      {
        type: "image_url",
        image_url: { url: `data:${image.mediaType};base64,${image.base64}` },
      },
    ],
  };
}

/** A message in the Anthropic Messages form; the picture comes first. */
function claudeMessage({ role, content, image }: LlmMessage): unknown {
  if (!image) return { role, content };
  return {
    role,
    content: [
      {
        type: "image",
        source: {
          type: "base64",
          media_type: image.mediaType,
          data: image.base64,
        },
      },
      { type: "text", text: content },
    ],
  };
}

/** Human-readable name of the active UI language, for prompt instructions. */
export function responseLanguageName(): string {
  const names: Record<string, string> = {
    en: "English",
    de: "German",
    fr: "French",
  };
  return names[getSettings().language ?? "en"] ?? "English";
}

// --- Provider resolution ---------------------------------------------------

interface ResolvedProvider {
  provider: LlmProvider;
  model: string;
  baseUrl: string;
  apiKey?: string;
  /** Time until response headers arrive (covers loading a local model). */
  timeoutMs?: number;
}

/**
 * A local runtime loads the model into memory on the first request, which
 * can take far longer than the default HTTP timeout.
 */
const LOCAL_TIMEOUT_MS = 180_000;

/**
 * Time until the response headers of a cloud request. A non-streamed answer
 * sends its headers only once it is complete, so the general 15 s HTTP
 * timeout is too short for larger models.
 */
const CLOUD_TIMEOUT_MS = 120_000;

/** Error text when the answer stopped at the token limit before any text. */
export const LLM_TRUNCATED = "AI answer stopped at the token limit";

/**
 * Room for a model that reasons before it answers. Current Claude and OpenAI
 * models think by default and the provider counts that thinking against the
 * limit of the answer, so a limit sized for the visible answer alone (16
 * tokens for one word, 400 for a small JSON object) is spent before the
 * first character. Measured on claude-opus-5-5: the one-word routing answer
 * failed at 16 tokens and a longer text was cut off at 1200.
 */
export const REASONING_HEADROOM_TOKENS = 4096;

/**
 * Extra room for the one repeat of a request whose answer the limit cut
 * although the model had reasoned (or had written nothing at all).
 */
export const REASONING_RETRY_TOKENS = 12_288;

/**
 * Providers whose current models reason by default. Other OpenAI-compatible
 * servers (custom, local) keep the exact limit and get the room only when
 * an answer shows that the model reasoned.
 */
function reasonsByDefault(p: ResolvedProvider): boolean {
  return (
    p.provider === "claude" ||
    (p.provider === "openai" &&
      new URL(p.baseUrl).hostname === "api.openai.com")
  );
}

/** The limit sent to the provider for an answer the caller caps at `maxTokens`. */
function providerTokenLimit(
  p: ResolvedProvider,
  maxTokens: number,
  attempt: number,
): number {
  return (
    maxTokens +
    (reasonsByDefault(p) ? REASONING_HEADROOM_TOKENS : 0) +
    (attempt > 0 ? REASONING_RETRY_TOKENS : 0)
  );
}

/**
 * OpenAI's own API takes `max_completion_tokens`; its reasoning models
 * reject `max_tokens`. OpenAI-compatible servers (custom, local) still take
 * `max_tokens`.
 */
function openAiTokenLimit(
  p: ResolvedProvider,
  maxTokens: number,
): Record<string, number> {
  const official =
    p.provider === "openai" && new URL(p.baseUrl).hostname === "api.openai.com";
  return official
    ? { max_completion_tokens: maxTokens }
    : { max_tokens: maxTokens };
}

/** Per-request options of {@link chatCompleteStream}. */
export interface CompletionOptions {
  /** Aborts the provider request (the cancel button of the feature). */
  signal?: AbortSignal;
  /**
   * Length of the start of the system prompt that stays the same from one
   * request to the next (the watchlist context of a chat). Claude caches it
   * (`cache_control`); OpenAI caches a repeated prefix by itself, so the
   * prompt keeps its stable part first for every provider.
   */
  cachePrefixChars?: number;
  /**
   * Prompt template and version for the AI record book; needed for a
   * stream, whose body runs outside the caller's `withAiPrompt` context.
   */
  promptId?: string;
}

/**
 * One repeat of a request the provider turned away as busy: 429 (rate
 * limit), 503 (unavailable), 529 (Anthropic overloaded), after its
 * `Retry-After` or a short pause. A timeout is not repeated: the provider
 * may still be working on (and billing) the first request.
 */
const LLM_RETRY = {
  retries: 1,
  retryStatuses: [429, 503, 529],
  retryTimeouts: false,
  backoffMs: 1_000,
} as const;

/**
 * Claude's system prompt as content blocks: the stable start carries a
 * cache breakpoint, the rest (lookups for this question) follows uncached.
 * A prefix below the model's cache minimum is simply not cached.
 */
function claudeSystem(
  system: string | undefined,
  cachePrefixChars: number | undefined,
): unknown {
  if (!system || !cachePrefixChars || cachePrefixChars <= 0) return system;
  const stable = system.slice(0, cachePrefixChars);
  const rest = system.slice(cachePrefixChars);
  return [
    { type: "text", text: stable, cache_control: { type: "ephemeral" } },
    ...(rest ? [{ type: "text", text: rest }] : []),
  ];
}

const nonNegative = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;

/** Usage of an OpenAI-compatible answer (`prompt_tokens` …). */
function openAiUsage(usage: unknown): AiUsage | undefined {
  if (typeof usage !== "object" || usage === null) return undefined;
  const u = usage as {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    prompt_tokens_details?: { cached_tokens?: unknown } | null;
  };
  return {
    inputTokens: nonNegative(u.prompt_tokens),
    outputTokens: nonNegative(u.completion_tokens),
    cachedInputTokens: nonNegative(u.prompt_tokens_details?.cached_tokens),
  };
}

/**
 * Usage of a Claude answer. `input_tokens` counts only the uncached rest;
 * the input is that plus what was written to and read from the cache.
 */
function claudeUsage(usage: unknown): AiUsage | undefined {
  if (typeof usage !== "object" || usage === null) return undefined;
  const u = usage as {
    input_tokens?: unknown;
    output_tokens?: unknown;
    cache_creation_input_tokens?: unknown;
    cache_read_input_tokens?: unknown;
  };
  const uncached = nonNegative(u.input_tokens);
  const written = nonNegative(u.cache_creation_input_tokens) ?? 0;
  const read = nonNegative(u.cache_read_input_tokens);
  return {
    inputTokens:
      uncached == null ? undefined : uncached + written + (read ?? 0),
    outputTokens: nonNegative(u.output_tokens),
    cachedInputTokens: read,
  };
}

/** Sums the counts of two answers (a request asked twice). */
function addUsage(a?: AiUsage, b?: AiUsage): AiUsage | undefined {
  if (!a) return b;
  if (!b) return a;
  const sum = (x?: number, y?: number): number | undefined =>
    x == null && y == null ? undefined : (x ?? 0) + (y ?? 0);
  return {
    inputTokens: sum(a.inputTokens, b.inputTokens),
    outputTokens: sum(a.outputTokens, b.outputTokens),
    cachedInputTokens: sum(a.cachedInputTokens, b.cachedInputTokens),
  };
}

const reportedModel = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.slice(0, 200) : undefined;

function normalizeBaseUrl(rawUrl: string, label: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`${label} must be a valid HTTP(S) URL`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`${label} must use HTTP or HTTPS`);
  }
  if (url.username || url.password) {
    throw new Error(`${label} must not contain embedded credentials`);
  }
  url.hash = "";
  return url.toString().replace(/\/+$/, "");
}

/** A cloud endpoint: key and watchlist data travel encrypted, except locally. */
function secureBaseUrl(rawUrl: string, label: string): string {
  const url = normalizeBaseUrl(rawUrl, label);
  if (!isSecureLlmBaseUrl(url)) {
    throw new Error(`${label} must use HTTPS unless it is on this computer`);
  }
  return url;
}

/**
 * Resolves endpoint, key and model from the saved settings. `requireModel:
 * false` is for listing the available models before one is chosen.
 */
export function resolveProvider({
  requireModel = true,
} = {}): ResolvedProvider {
  const settings = getSettings();
  const llm = settings.llm;
  const provider: LlmProvider = llm?.provider ?? "openai";
  const model = llm?.model.trim() ?? "";
  // Strip trailing slash so `${baseUrl}/v1/messages` composes cleanly.
  const baseUrlSetting = llm?.baseUrl?.trim();
  if (requireModel && !model) {
    throw new Error(`${LLM_NOT_CONFIGURED}: no model configured`);
  }

  if (provider === "local") {
    // No API key: a local runtime needs none, and a stored cloud key must
    // not be sent to whatever listens on a local port.
    const baseUrl = normalizeBaseUrl(
      baseUrlSetting || DEFAULT_LOCAL_BASE_URL,
      "Local model base URL",
    );
    if (!isLoopbackUrl(baseUrl)) {
      throw new Error(
        "Local model base URL must point to this computer (localhost)",
      );
    }
    assertAiEndpointAllowed(baseUrl); // machine-wide policy (policy.service.ts)
    return { provider, model, baseUrl, timeoutMs: LOCAL_TIMEOUT_MS };
  }

  // The endpoint first: a stored key is bound to the origin it was saved
  // for and is sent nowhere else (settings.service.ts).
  const baseUrl =
    provider === "custom"
      ? baseUrlSetting
        ? secureBaseUrl(baseUrlSetting, "Custom provider base URL")
        : null
      : secureBaseUrl(
          baseUrlSetting || OFFICIAL_LLM_BASE_URLS[provider],
          provider === "claude" ? "Claude base URL" : "OpenAI base URL",
        );
  if (!baseUrl) {
    throw new Error(
      `${LLM_NOT_CONFIGURED}: no base URL configured for the custom provider`,
    );
  }
  assertAiEndpointAllowed(baseUrl); // before a key is looked up or sent
  // API key is optional for a custom base URL (local proxies may not require
  // auth); the official endpoints always need one. Fail before the request so
  // the renderer can route the user to the AI settings instead of showing 401.
  const apiKey = getLlmApiKey(provider, baseUrl) ?? undefined;
  if (provider !== "custom" && !baseUrlSetting && !apiKey) {
    throw new Error(`${LLM_NOT_CONFIGURED}: no API key configured`);
  }
  return { provider, model, baseUrl, apiKey };
}

/** Claude's safety classifiers ended the answer (`stop_reason: "refusal"`). */
const CLAUDE_DECLINED = "Claude declined to answer this request";

// --- Streaming --------------------------------------------------------------

/** What a finished stream reports besides its text. */
export interface StreamResult {
  /** The model that answered: as the provider reported it, else as configured. */
  model: string;
}

/**
 * Token stream over SSE. For Claude, the Anthropic `stream: true` protocol is
 * parsed; for OpenAI/custom, the OpenAI `chat/completions` protocol. `signal`
 * aborts it. The generator's return value names the model that answered.
 */
export async function* chatCompleteStream(
  messages: readonly LlmMessage[],
  signal?: AbortSignal,
  /** Hard cap on the answer; omitted, the provider default applies. */
  maxTokens?: number,
  options: Omit<CompletionOptions, "signal"> = {},
): AsyncGenerator<string, StreamResult, unknown> {
  const p = resolveProvider();
  const startedAt = Date.now();
  let response = "";
  let error: unknown;
  let finished = false;
  let inner: AsyncGenerator<string, StreamEnd, unknown> | undefined;
  /** Model and usage of the provider requests so far. */
  let reported: string | undefined;
  let usage: AiUsage | undefined;
  const settled = { signal, ...options };
  try {
    for (let attempt = 0; ; attempt++) {
      // Claude needs a limit; without one its stream gets the default.
      const limit =
        maxTokens ?? (p.provider === "claude" ? CLAUDE_STREAM_TOKENS : null);
      const sent =
        limit == null ? undefined : providerTokenLimit(p, limit, attempt);
      inner =
        p.provider === "claude"
          ? claudeStream(p, messages, settled, sent ?? CLAUDE_STREAM_TOKENS)
          : openAiStream(p, messages, settled, sent);
      let end: StreamEnd;
      for (;;) {
        const step = await inner.next();
        if (step.done) {
          end = step.value;
          break;
        }
        response += step.value;
        if (response.length > MAX_ANSWER_CHARS)
          throw new Error("LLM answer too long");
        yield step.value;
      }
      inner = undefined;
      reported = end.model ?? reported;
      // Cut before the first character: the limit went into reasoning. Ask
      // once more with more room; text already shown is never replaced.
      if (!end.truncated || response !== "") {
        usage = addUsage(usage, end.usage);
        break;
      }
      if (attempt > 0 || limit == null) {
        usage = addUsage(usage, end.usage);
        throw new Error(`${LLM_TRUNCATED} (${limit ?? "provider default"})`);
      }
      recordAiCall({
        provider: p.provider,
        model: p.model,
        baseUrl: p.baseUrl,
        messages: logged(messages),
        startedAt,
        promptId: options.promptId,
        resolvedModel: end.model,
        usage: end.usage,
        error: new Error(`${LLM_TRUNCATED} (${limit}); asked again`),
      });
    }
    finished = true;
    return { model: reported ?? p.model };
  } catch (err) {
    error = err;
    throw err;
  } finally {
    // The consumer stopped reading: close the provider connection too.
    await inner?.return({ truncated: false }).catch(() => undefined);
    // Not finished and no error: the consumer stopped reading (cancel).
    recordAiCall({
      provider: p.provider,
      model: p.model,
      baseUrl: p.baseUrl,
      messages: logged(messages),
      startedAt,
      promptId: options.promptId,
      response,
      error,
      resolvedModel: reported,
      usage,
      aborted: Boolean(signal?.aborted) || (!finished && error == null),
    });
  }
}

/** How a provider stream ended. */
interface StreamEnd {
  /** The provider stopped at the token limit. */
  truncated: boolean;
  /** The model id the provider reported, if any. */
  model?: string;
  usage?: AiUsage;
}

/** Limit of a Claude stream whose caller sets none. */
const CLAUDE_STREAM_TOKENS = 2048;

async function* openAiStream(
  p: ResolvedProvider,
  messages: readonly LlmMessage[],
  options: CompletionOptions,
  maxTokens?: number,
): AsyncGenerator<string, StreamEnd, unknown> {
  const { signal } = options;
  const res = await fetchWithResilience(
    `${p.baseUrl}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: p.model,
        messages: messages.map(openAiMessage),
        stream: true,
        // The token counts arrive in a last chunk without choices.
        stream_options: { include_usage: true },
        ...(maxTokens ? openAiTokenLimit(p, maxTokens) : {}),
      }),
      signal,
    },
    { timeoutMs: p.timeoutMs ?? CLOUD_TIMEOUT_MS, ...LLM_RETRY },
  );
  if (!res.ok || !res.body)
    throw new Error(`LLM ${res.status}: ${await readErrorText(res)}`);
  let truncated = false;
  let model: string | undefined;
  let usage: AiUsage | undefined;
  for await (const data of sseLines(res.body, signal)) {
    if (data === "[DONE]") break;
    const json = parseSseJson<{
      model?: unknown;
      choices?: Array<{
        delta?: { content?: string };
        finish_reason?: string | null;
      }>;
      usage?: unknown;
      error?: { message?: string };
    }>(data);
    if (!json) continue;
    // An error mid-stream must end the answer visibly, not as a short reply.
    if (json.error) throw new Error(`LLM: ${json.error.message ?? "error"}`);
    model = reportedModel(json.model) ?? model;
    if (json.usage) usage = openAiUsage(json.usage) ?? usage;
    const choice = json.choices?.[0];
    if (choice?.finish_reason === "length") truncated = true;
    if (choice?.delta?.content) yield choice.delta.content;
  }
  return { truncated, model, usage };
}

async function* claudeStream(
  p: ResolvedProvider,
  messages: readonly LlmMessage[],
  options: CompletionOptions,
  maxTokens: number = CLAUDE_STREAM_TOKENS,
): AsyncGenerator<string, StreamEnd, unknown> {
  const { signal } = options;
  const system = messages.find((m) => m.role === "system")?.content;
  const rest = messages.filter((m) => m.role !== "system").map(claudeMessage);
  const res = await fetchWithResilience(
    `${p.baseUrl}/v1/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(p.apiKey ? { "x-api-key": p.apiKey } : {}),
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: p.model,
        max_tokens: maxTokens,
        system: claudeSystem(system, options.cachePrefixChars),
        messages: rest,
        stream: true,
      }),
      signal,
    },
    { timeoutMs: p.timeoutMs ?? CLOUD_TIMEOUT_MS, ...LLM_RETRY },
  );
  if (!res.ok || !res.body)
    throw new Error(`Claude ${res.status}: ${await readErrorText(res)}`);
  let truncated = false;
  let model: string | undefined;
  /** Input counts arrive with `message_start`, the output count at the end. */
  let usage: AiUsage | undefined;
  for await (const data of sseLines(res.body, signal)) {
    const json = parseSseJson<{
      type?: string;
      message?: { model?: unknown; usage?: unknown };
      delta?: { type?: string; text?: string; stop_reason?: string };
      usage?: { output_tokens?: unknown };
      error?: { type?: string; message?: string };
    }>(data);
    if (!json) continue;
    // e.g. `overloaded_error` mid-stream: without this the answer just stops.
    if (json.type === "error") {
      throw new Error(
        `Claude: ${json.error?.message ?? json.error?.type ?? "stream error"}`,
      );
    }
    if (json.type === "message_start") {
      model = reportedModel(json.message?.model) ?? model;
      usage = claudeUsage(json.message?.usage) ?? usage;
    }
    if (json.type === "message_delta") {
      const output = nonNegative(json.usage?.output_tokens);
      if (output != null) usage = { ...usage, outputTokens: output };
      if (json.delta?.stop_reason === "refusal")
        throw new Error(CLAUDE_DECLINED);
      if (json.delta?.stop_reason === "max_tokens") truncated = true;
    }
    if (json.type === "content_block_delta" && json.delta?.text)
      yield json.delta.text;
  }
  return { truncated, model, usage };
}

/** One SSE payload as JSON; null for a line that is not (yet) valid JSON. */
function parseSseJson<T>(data: string): T | null {
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
}

/**
 * Longest answer kept from one call, far above anything a model writes: a
 * server that streams without end is cut off instead of filling the memory.
 */
const MAX_ANSWER_CHARS = 8 * 1024 * 1024;

/** Splits an SSE body stream into the payload of the `data:` lines. */
async function* sseLines(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      if (signal?.aborted) return;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      assertStreamLineSize(buffer);
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("data:")) {
          yield trimmed.slice(5).trim();
        }
      }
    }
  } catch (error) {
    // Stop the download as well, not only the reading.
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
