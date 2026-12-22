import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import {
  clipForLog,
  endpointHostOf,
  requestForLog,
  type AiLogDetail,
} from "@shared/ai-log";
import { isLoopbackUrl } from "@shared/llm-config";

/**
 * Records every request to an AI provider in the local record book
 * (shared/ai-log.ts). The sink is injected at start-up (main/index.ts), so
 * this module has no database import and the LLM client stays testable.
 * Recording never fails a request: a sink error is only logged.
 */

export type AiLogSink = (entry: Omit<AiLogDetail, "id">) => void;

let sink: AiLogSink | null = null;
let enabled: () => boolean = () => true;

/** Wires the record book; `isEnabled` reads the user's setting per call. */
export function configureAiLog(
  nextSink: AiLogSink | null,
  isEnabled: () => boolean = () => true,
): void {
  sink = nextSink;
  enabled = isEnabled;
}

/** What the record book files a request under, set by whoever asked. */
interface AiCallContext {
  feature?: string;
  /** Prompt template and version, e.g. `watchlistChat@1`. */
  promptId?: string;
}

const callContext = new AsyncLocalStorage<AiCallContext>();

function withContext<T>(patch: AiCallContext, fn: () => T): T {
  return callContext.run({ ...callContext.getStore(), ...patch }, fn);
}

/** Runs `fn` with `feature` as the origin of the AI calls made inside it. */
export function withAiFeature<T>(feature: string, fn: () => T): T {
  return withContext({ feature }, fn);
}

/** Files the AI calls made inside `fn` under a prompt template and version. */
export function withAiPrompt<T>(promptId: string, fn: () => T): T {
  return withContext({ promptId }, fn);
}

export function currentAiFeature(): string {
  return callContext.getStore()?.feature ?? "other";
}

/** SHA-256 of the system prompt as sent, first 16 hex digits. */
export function promptHashOf(
  messages: ReadonlyArray<{ role: string; content: string }>,
): string | undefined {
  const system = messages.find((m) => m.role === "system")?.content;
  if (!system) return undefined;
  return createHash("sha256").update(system).digest("hex").slice(0, 16);
}

/** Token counts as the provider reported them. */
export interface AiUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}

const tokenCount = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;

/** Only the counts the provider actually reported. */
function usageFields(usage: AiUsage | undefined): AiUsage {
  const inputTokens = tokenCount(usage?.inputTokens);
  const outputTokens = tokenCount(usage?.outputTokens);
  const cachedInputTokens = tokenCount(usage?.cachedInputTokens);
  return {
    ...(inputTokens == null ? {} : { inputTokens }),
    ...(outputTokens == null ? {} : { outputTokens }),
    ...(cachedInputTokens == null ? {} : { cachedInputTokens }),
  };
}

export interface AiCallRecord {
  provider: string;
  model: string;
  baseUrl: string;
  messages: ReadonlyArray<{ role: string; content: string }>;
  startedAt: number;
  response?: string;
  error?: unknown;
  aborted?: boolean;
  /** The model id the provider reported in its answer. */
  resolvedModel?: string;
  usage?: AiUsage;
  /**
   * Overrides the prompt template of the surrounding context (a stream's
   * body runs outside the context it was created in).
   */
  promptId?: string;
}

function errorText(error: unknown): string | undefined {
  if (error == null) return undefined;
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

export function recordAiCall(call: AiCallRecord): void {
  if (!sink) return;
  try {
    if (!enabled()) return;
    const response = call.response ?? "";
    const requestChars = call.messages.reduce(
      (sum, m) => sum + m.content.length,
      0,
    );
    const error = errorText(call.error);
    const context = callContext.getStore() ?? {};
    const promptId = call.promptId ?? context.promptId;
    const promptHash = promptHashOf(call.messages);
    sink({
      at: new Date(call.startedAt).toISOString(),
      feature: currentAiFeature().slice(0, 80),
      provider: call.provider,
      model: call.model.slice(0, 200),
      endpointHost: endpointHostOf(call.baseUrl),
      local: isLoopbackUrl(call.baseUrl),
      status: call.aborted ? "aborted" : call.error == null ? "ok" : "error",
      durationMs: Math.max(0, Date.now() - call.startedAt),
      requestChars,
      responseChars: response.length,
      ...(error ? { error } : {}),
      ...(call.resolvedModel
        ? { resolvedModel: call.resolvedModel.slice(0, 200) }
        : {}),
      ...usageFields(call.usage),
      ...(promptId ? { promptId: promptId.slice(0, 120) } : {}),
      ...(promptHash ? { promptHash } : {}),
      request: requestForLog(call.messages),
      response: clipForLog(response),
    });
  } catch (error) {
    console.warn("Writing the AI record book failed:", error);
  }
}
