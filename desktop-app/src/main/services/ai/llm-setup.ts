import type { LlmConnectionTest, LocalRuntimeStatus } from "@shared/ipc-schema";
import {
  LLM_NOT_CONFIGURED,
  LOCAL_RUNTIMES,
  type LocalRuntime,
} from "@shared/llm-config";
import {
  DEFAULT_CONTEXT_TOKENS,
  type LlmCapabilities,
} from "@shared/llm-capabilities";
import {
  fetchWithResilience,
  HttpRequestError,
  readErrorText,
  readJsonLimited,
} from "../core/http.service";
import { getSettings, setLlmCapabilities } from "../core/settings.service";
import { chatCompleteStream, resolveProvider } from "./llm-client";

/** Model lists and model details are small; this leaves ample room. */
const SETUP_JSON_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Setting up the AI provider: connection test with the size of the model's
 * context, model list and local runtimes.
 */

/** Longest provider response passed to the renderer as diagnosis detail. */
const MAX_DETAIL_CHARS = 300;

/**
 * Sends a minimal request over the same streaming path the chat uses and
 * stops at the first token. A real completion (not just `/models`) is the
 * only check that covers key, endpoint AND model name at once.
 */
export async function testLlmConnection(): Promise<LlmConnectionTest> {
  const started = Date.now();
  const result = (
    code: LlmConnectionTest["code"],
    detail?: string,
  ): LlmConnectionTest => ({
    ok: code === "ok",
    code,
    detail: detail?.slice(0, MAX_DETAIL_CHARS),
    latencyMs: Date.now() - started,
  });
  const controller = new AbortController();
  let received = false;
  try {
    for await (const token of chatCompleteStream(
      [{ role: "user", content: "Reply with: ok" }],
      controller.signal,
    )) {
      // The answer is a word; reading it to the end files the test in
      // the record book as answered instead of "aborted".
      if (token) received = true;
    }
    // HTTP 200 with a web page or an empty body is a server, not a model:
    // the test passes only when text came back.
    if (received) {
      // What the model can serve; a failed probe never fails the test.
      const capabilities = await probeLlmCapabilities().catch(
        (error: unknown) => {
          console.warn("AI capability probe failed:", error);
          return undefined;
        },
      );
      if (capabilities) {
        try {
          setLlmCapabilities(capabilities);
        } catch (error) {
          console.warn("Saving the AI capabilities failed:", error);
        }
      }
      return { ...result("ok"), ...(capabilities ? { capabilities } : {}) };
    }
    return result(
      "error",
      "The server answered, but not with a model's text. Check the address (it usually ends in /v1) and the model name.",
    );
  } catch (error) {
    return result(classifyLlmError(error), errorText(error));
  } finally {
    // Close the connection instead of streaming the rest of the answer.
    controller.abort();
  }
}

// --- Capability probe ---------------------------------------------------------

/** Time per metadata request of the probe (local servers answer at once). */
const PROBE_META_TIMEOUT_MS = 3_000;

/** What the server says about the model, where it says anything. */
interface ServerFacts {
  contextTokens?: number;
}

const positiveInt = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;

/** The server root of an OpenAI-compatible base URL (".../v1" removed). */
function serverRoot(baseUrl: string): string {
  return baseUrl.replace(/\/v1$/, "");
}

async function probeJson(
  url: string,
  init: RequestInit = {},
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithResilience(url, init, {
      retries: 0,
      timeoutMs: PROBE_META_TIMEOUT_MS,
    });
    if (!res.ok) return null;
    const data = (await readJsonLimited(res, SETUP_JSON_MAX_BYTES)) as unknown;
    return typeof data === "object" && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Ollama `POST /api/show`: `model_info["<arch>.context_length"]` is what the
 * model was trained for, a `PARAMETER num_ctx` in the Modelfile what Ollama
 * runs it with; without one Ollama uses its default window (4 096 tokens
 * unless the user raised `OLLAMA_CONTEXT_LENGTH`).
 */
export function ollamaFacts(show: Record<string, unknown>): ServerFacts {
  const info = (show.model_info ?? {}) as Record<string, unknown>;
  const trained = Object.entries(info)
    .filter(([key]) => key.endsWith(".context_length"))
    .map(([, value]) => positiveInt(value))
    .find((value) => value != null);
  const modelfile = typeof show.modelfile === "string" ? show.modelfile : "";
  const parameters = typeof show.parameters === "string" ? show.parameters : "";
  const numCtx = /(?:^|\n)\s*(?:PARAMETER\s+)?num_ctx\s+(\d+)/i.exec(
    `${parameters}\n${modelfile}`,
  )?.[1];
  const runtime = numCtx ? Number(numCtx) : DEFAULT_CONTEXT_TOKENS.local;
  return { contextTokens: trained ? Math.min(trained, runtime) : runtime };
}

/**
 * LM Studio `GET /api/v0/models/{model}`: `max_context_length` is the
 * model's maximum, the loaded window is usually smaller (4 096 by default);
 * a `loaded_context_length`, where the server sends one, wins.
 */
export function lmStudioFacts(model: Record<string, unknown>): ServerFacts {
  const max = positiveInt(model.max_context_length);
  const loaded = positiveInt(model.loaded_context_length);
  if (!loaded && !max) return {};
  return {
    contextTokens:
      loaded ?? Math.min(max ?? Infinity, DEFAULT_CONTEXT_TOKENS.local),
  };
}

/**
 * llama.cpp `GET /props`: `default_generation_settings.n_ctx` is the window
 * of one slot.
 */
export function llamaCppFacts(props: Record<string, unknown>): ServerFacts {
  const settings = (props.default_generation_settings ?? {}) as Record<
    string,
    unknown
  >;
  const contextTokens = positiveInt(settings.n_ctx) ?? positiveInt(props.n_ctx);
  return contextTokens ? { contextTokens } : {};
}

/** Reads what the server reports about the configured model. */
async function serverFacts(
  p: ReturnType<typeof resolveProvider>,
): Promise<ServerFacts> {
  if (p.provider === "claude") {
    // The Models API reports the context window (`max_input_tokens`).
    const model = await probeJson(
      `${p.baseUrl}/v1/models/${encodeURIComponent(p.model)}`,
      {
        headers: {
          ...(p.apiKey ? { "x-api-key": p.apiKey } : {}),
          "anthropic-version": "2023-06-01",
        },
      },
    );
    const contextTokens = positiveInt(model?.max_input_tokens);
    return contextTokens ? { contextTokens } : {};
  }
  // Runtime endpoints exist only on local servers; the base URL is
  // loopback (resolveProvider), so nothing leaves this computer.
  if (p.provider !== "local") return {};
  const root = serverRoot(p.baseUrl);
  const show = await probeJson(`${root}/api/show`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: p.model }),
  });
  if (show) return ollamaFacts(show);
  const lmStudio = await probeJson(
    `${root}/api/v0/models/${encodeURIComponent(p.model)}`,
  );
  if (lmStudio) return lmStudioFacts(lmStudio);
  const props = await probeJson(`${root}/props`);
  if (props) return llamaCppFacts(props);
  return {};
}

/**
 * The context window the server reports for the configured model, or a
 * conservative default.
 */
export async function probeLlmCapabilities(): Promise<LlmCapabilities> {
  const p = resolveProvider();
  const { contextTokens } = await serverFacts(p);
  const baseUrl = getSettings().llm?.baseUrl?.trim();
  return {
    provider: p.provider,
    model: p.model,
    ...(baseUrl ? { baseUrl } : {}),
    checkedAt: new Date().toISOString(),
    contextTokens: contextTokens ?? DEFAULT_CONTEXT_TOKENS[p.provider],
    contextSource: contextTokens ? "reported" : "default",
  };
}

/** Maps a failed LLM call to the hint the settings page shows. */
export function classifyLlmError(error: unknown): LlmConnectionTest["code"] {
  const message = errorText(error);
  if (message.startsWith(LLM_NOT_CONFIGURED)) return "not_configured";
  const status = /^(?:LLM|Claude) (\d{3})\b/.exec(message)?.[1];
  if (status === "401" || status === "403") return "auth";
  if (status === "404") return "not_found";
  // Ollama answers an unknown model on /chat/completions with 404, but some
  // OpenAI-compatible servers use 400 with a "model not found" message.
  if (status && /model.*(not found|does not exist)/i.test(message))
    return "not_found";
  if (status) return "error";
  // No HTTP status: the server was not reachable (refused, DNS, timeout).
  if (error instanceof HttpRequestError || error instanceof TypeError)
    return "unreachable";
  return "error";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Model IDs the configured endpoint offers right now. Read live from the
 * provider (`GET /models`), so new models appear without an app update.
 */
export async function listLlmModels(): Promise<{
  models: Array<{ id: string; label?: string }>;
}> {
  const p = resolveProvider({ requireModel: false });
  if (p.provider === "claude") {
    const res = await fetchWithResilience(`${p.baseUrl}/v1/models?limit=100`, {
      headers: {
        ...(p.apiKey ? { "x-api-key": p.apiKey } : {}),
        "anthropic-version": "2023-06-01",
      },
    });
    if (!res.ok)
      throw new Error(`Claude ${res.status}: ${await readErrorText(res)}`);
    const data = (await readJsonLimited(res, SETUP_JSON_MAX_BYTES)) as {
      data?: Array<{ id?: unknown; display_name?: unknown }>;
    };
    // Anthropic returns the newest models first; keep that order.
    return {
      models: (data.data ?? []).flatMap((m) =>
        typeof m.id === "string"
          ? [
              {
                id: m.id,
                label:
                  typeof m.display_name === "string"
                    ? m.display_name
                    : undefined,
              },
            ]
          : [],
      ),
    };
  }

  const res = await fetchWithResilience(
    `${p.baseUrl}/models`,
    { headers: p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {} },
    { timeoutMs: p.provider === "local" ? 10_000 : undefined },
  );
  if (!res.ok)
    throw new Error(`LLM ${res.status}: ${await readErrorText(res)}`);
  const data = (await readJsonLimited(res, SETUP_JSON_MAX_BYTES)) as {
    data?: Array<{ id?: unknown; created?: unknown }>;
  };
  const models = (data.data ?? [])
    .flatMap((m) =>
      typeof m.id === "string"
        ? [{ id: m.id, created: typeof m.created === "number" ? m.created : 0 }]
        : [],
    )
    .filter((m) => p.provider !== "openai" || isOpenAiChatModel(m.id))
    // Newest first (OpenAI/Ollama report `created`), then by name.
    .sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  return { models: models.map(({ id }) => ({ id })) };
}

/**
 * Probes the known local runtimes on their default ports, so the settings
 * can preselect whichever one is running. Fixed loopback URLs only; nothing
 * user-supplied is fetched here.
 */
export async function detectLocalRuntimes(): Promise<LocalRuntimeStatus[]> {
  const entries = Object.entries(LOCAL_RUNTIMES) as Array<
    [LocalRuntime, (typeof LOCAL_RUNTIMES)[LocalRuntime]]
  >;
  return Promise.all(
    entries.map(async ([runtime, { baseUrl }]) => {
      try {
        const res = await fetchWithResilience(
          `${baseUrl}/models`,
          {},
          { retries: 0, timeoutMs: 1_500 },
        );
        if (!res.ok) return { runtime, baseUrl, reachable: false };
        const data = (await readJsonLimited(res, SETUP_JSON_MAX_BYTES)) as {
          data?: unknown[];
        };
        return {
          runtime,
          baseUrl,
          reachable: true,
          modelCount: Array.isArray(data.data) ? data.data.length : 0,
        };
      } catch {
        return { runtime, baseUrl, reachable: false };
      }
    }),
  );
}

/**
 * OpenAI's `/models` also lists embedding, audio, image and moderation
 * models, which cannot answer chat requests.
 */
function isOpenAiChatModel(id: string): boolean {
  return !/embedding|whisper|tts|dall-e|image|audio|realtime|transcribe|moderation|search|davinci|babbage/i.test(
    id,
  );
}
