import { z } from "zod";

/**
 * How much context the configured AI model takes, found by the capability
 * probe that "Test connection" runs. The app sizes the chat's watchlist
 * context from it.
 */

export const LlmCapabilitiesSchema = z.object({
  /** Provider, model and endpoint the probe ran against. */
  provider: z.string().max(40),
  model: z.string().max(200),
  baseUrl: z.string().max(2_000).optional(),
  /** ISO time of the probe. */
  checkedAt: z.string().max(40),
  /** Tokens of context the model works with; see `contextSource`. */
  contextTokens: z.number().int().positive(),
  /**
   * `reported`: read from the server (Ollama `/api/show`, LM Studio
   * `/api/v0/models`, llama.cpp `/props`, Anthropic `/v1/models`).
   * `default`: not reported; a conservative value for the provider.
   */
  contextSource: z.enum(["reported", "default"]),
});
export type LlmCapabilities = z.infer<typeof LlmCapabilitiesSchema>;

/**
 * Context assumed when the server reports none. Ollama and LM Studio load
 * a model with a 4 096-token window unless the user set more; a custom
 * endpoint may be anything; the official clouds serve far larger windows.
 */
export const DEFAULT_CONTEXT_TOKENS = {
  local: 4_096,
  custom: 8_192,
  openai: 128_000,
  claude: 200_000,
} as const;

/** What a request needs besides the watchlist data, in tokens. */
const RESERVED_TOKENS = {
  /** System rules of the chat . */
  prompt: 2_500,
  /** The recent conversation the chat sends along. */
  history: 1_500,
  /** The answer (CHAT_MAX_TOKENS). */
  answer: 1_024,
};

/**
 * Characters per token for the context estimate. Text with numbers and
 * place names runs at about three; lower is safer.
 */
const CHARS_PER_TOKEN = 3;

/** One line of the watchlist context is about this long. */
const CHARS_PER_LINE = 170;

/** Fixed part of the context (totals, provenance, limitations). */
const CONTEXT_HEAD_CHARS = 2_000;

export interface ContextBudget {
  /** Most characters of context to send. */
  maxChars: number;
  /** Most rows to list one per line; the rest is summarised. */
  maxRows: number;
}

/** Upper bounds that hold for any model (IPC limit, 100 listed rows). */
export const CONTEXT_BUDGET_CAP: ContextBudget = {
  maxChars: 60_000,
  maxRows: 100,
};

/** Smallest context worth sending: the totals and a few rows. */
const CONTEXT_BUDGET_FLOOR: ContextBudget = {
  maxChars: 3_000,
  maxRows: 5,
};

/**
 * How much watchlist context the chat may send to a model with
 * `contextTokens` of context. Without a probe result the full cap applies,
 * as before (the probe runs with "Test connection").
 */
export function contextBudgetFor(contextTokens?: number | null): ContextBudget {
  if (contextTokens == null || !Number.isFinite(contextTokens)) {
    return CONTEXT_BUDGET_CAP;
  }
  const reserved =
    RESERVED_TOKENS.prompt + RESERVED_TOKENS.history + RESERVED_TOKENS.answer;
  const maxChars = Math.min(
    CONTEXT_BUDGET_CAP.maxChars,
    Math.max(
      CONTEXT_BUDGET_FLOOR.maxChars,
      Math.floor((contextTokens - reserved) * CHARS_PER_TOKEN),
    ),
  );
  const maxRows = Math.min(
    CONTEXT_BUDGET_CAP.maxRows,
    Math.max(
      CONTEXT_BUDGET_FLOOR.maxRows,
      Math.floor((maxChars - CONTEXT_HEAD_CHARS) / CHARS_PER_LINE),
    ),
  );
  return { maxChars, maxRows };
}

/**
 * The probe result that applies to the configured model, or null when the
 * model changed since (or was never probed).
 */
export function capabilitiesFor(
  capabilities: LlmCapabilities | undefined,
  llm: { provider: string; model: string; baseUrl?: string } | undefined,
): LlmCapabilities | null {
  if (!capabilities || !llm) return null;
  return capabilities.provider === llm.provider &&
    capabilities.model === llm.model.trim() &&
    (capabilities.baseUrl ?? "") === (llm.baseUrl?.trim() ?? "")
    ? capabilities
    : null;
}
