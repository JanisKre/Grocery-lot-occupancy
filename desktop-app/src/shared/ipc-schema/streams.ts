import { z } from "zod";
import { OLLAMA_HF_MODEL_PATTERN } from "../llm-config";
import { ChatMessageSchema, IdSchema } from "../types";

/** Messages of the conversation one question carries along. */
export const LLM_STREAM_MAX_MESSAGES = 20;

/**
 * One question to the assistant (channel `llm:stream`, NOT via invoke). The
 * main process adds the figures of the open watchlist itself, with the
 * held-out returns left out; the assistant only reads.
 */
export const LlmStreamRequestSchema = z.object({
  messages: z.array(ChatMessageSchema).min(1).max(LLM_STREAM_MAX_MESSAGES),
  /** Null: no watchlist is open. */
  watchlistId: IdSchema.nullable(),
});
export type LlmStreamRequest = z.infer<typeof LlmStreamRequestSchema>;

/** Validated envelopes for the send/receive streaming IPC channels. */
const StreamIdSchema = z.string().uuid();
export const LlmStreamEnvelopeSchema = z.object({
  streamId: StreamIdSchema,
  req: LlmStreamRequestSchema,
});
export const StreamCancelSchema = z.object({ streamId: StreamIdSchema });
export const ModelDownloadEnvelopeSchema = z.object({
  streamId: StreamIdSchema,
});
export const OllamaPullEnvelopeSchema = z.object({
  streamId: StreamIdSchema,
  /** A Hugging Face GGUF. */
  model: z.string().max(300).regex(OLLAMA_HF_MODEL_PATTERN),
});

/** A single chunk that the main process sends over the stream response channel. */
export const LlmStreamChunkSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("token"), token: z.string() }),
  // `model`: the model id the provider reported for the answer, if any.
  z.object({ type: z.literal("done"), model: z.string().max(200).optional() }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type LlmStreamChunk = z.infer<typeof LlmStreamChunkSchema>;

/**
 * Chunks of the model download (channel `model:download`, same send/receive
 * pattern as `llm:stream`). `unavailable` = no download source configured
 * -> the renderer shows the manual installation instructions instead.
 */
export const ModelDownloadChunkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("progress"),
    receivedBytes: z.number().nonnegative(),
    totalBytes: z.number().nonnegative().nullable(),
  }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.literal("unavailable") }),
]);
export type ModelDownloadChunk = z.infer<typeof ModelDownloadChunkSchema>;

/**
 * Chunks of an Ollama model pull (channel `ollama:pull`, same send/receive
 * pattern as `model:download`). `status` is Ollama's own progress label.
 */
export const OllamaPullChunkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("progress"),
    status: z.string(),
    completedBytes: z.number().nonnegative().nullable(),
    totalBytes: z.number().nonnegative().nullable(),
  }),
  z.object({ type: z.literal("done"), model: z.string() }),
  z.object({
    type: z.literal("error"),
    message: z.string(),
    /** `unreachable` = no Ollama listening → the renderer shows install hints. */
    code: z.enum(["unreachable", "error"]),
  }),
]);
export type OllamaPullChunk = z.infer<typeof OllamaPullChunkSchema>;
