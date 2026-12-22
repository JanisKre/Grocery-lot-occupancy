import { ipcMain } from "electron";
import { z } from "zod";
import { appError } from "@shared/errors";
import { IPC_STREAM } from "@shared/ipc-channels";
import {
  LlmStreamEnvelopeSchema,
  ModelDownloadEnvelopeSchema,
  OllamaPullEnvelopeSchema,
  StreamCancelSchema,
  type LlmStreamChunk,
  type ModelDownloadChunk,
  type OllamaPullChunk,
} from "@shared/ipc-schema";
import { withAiFeature } from "../../services/ai/ai-log.service";
import { chatStream } from "../../services/ai/chat.service";
import {
  OllamaUnreachableError,
  pullOllamaModel,
} from "../../services/ai/ollama.service";
import { downloadModel } from "../../services/imagery/model.service";
import { isTrustedSender } from "../handle";

type LlmStreamEnvelope = z.infer<typeof LlmStreamEnvelopeSchema>;
type ModelDownloadEnvelope = z.infer<typeof ModelDownloadEnvelopeSchema>;
type OllamaPullEnvelope = z.infer<typeof OllamaPullEnvelopeSchema>;

/**
 * Streams do not run over invoke: the window sends `<channel>` with a random
 * stream id, chunks come back on `<channel>:<stream id>`, and
 * `<channel>:cancel` stops it. Every message is checked for its sender and
 * its shape first.
 */
function registerStream<Envelope extends { streamId: string }, Chunk>(
  channel: string,
  schema: z.ZodType<Envelope>,
  run: (
    envelope: Envelope,
    send: (chunk: Chunk) => void,
    signal: AbortSignal,
  ) => Promise<void>,
  failed: (message: string, error: unknown) => Chunk,
): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(channel, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const sender = event.sender;
    const sendTo =
      (streamId: string) =>
      (chunk: Chunk): void => {
        if (!sender.isDestroyed()) sender.send(`${channel}:${streamId}`, chunk);
      };
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      // A refused request still gets an answer, or the window waits forever.
      const id = StreamCancelSchema.safeParse(raw);
      if (id.success)
        sendTo(id.data.streamId)(
          failed("The request is too long or incomplete.", parsed.error),
        );
      return;
    }
    const { streamId } = parsed.data;
    if (active.has(streamId)) return;
    const send = sendTo(streamId);
    const controller = new AbortController();
    active.set(streamId, controller);
    run(parsed.data, send, controller.signal)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn(`${channel} failed:`, error);
        send(
          failed(error instanceof Error ? error.message : String(error), error),
        );
      })
      .finally(() => active.delete(streamId));
  });

  ipcMain.on(`${channel}:cancel`, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (parsed.success) active.get(parsed.data.streamId)?.abort();
  });
}

export function registerStreamHandlers(): void {
  registerStream<LlmStreamEnvelope, LlmStreamChunk>(
    IPC_STREAM.llm,
    LlmStreamEnvelopeSchema,
    ({ req }, send, signal) =>
      withAiFeature(IPC_STREAM.llm, async () => {
        const stream = chatStream(req.messages, req.watchlistId, signal);
        let empty = true;
        // Read by hand: the return value names the model that answered.
        for (;;) {
          const step = await stream.next();
          if (step.done) {
            if (empty && !signal.aborted)
              throw appError("LLM_EMPTY_ANSWER", "The model wrote nothing.");
            send({ type: "done", model: step.value.model });
            return;
          }
          if (step.value.trim()) empty = false;
          send({ type: "token", token: step.value });
        }
      }),
    (message) => ({ type: "error", message }),
  );

  registerStream<ModelDownloadEnvelope, ModelDownloadChunk>(
    IPC_STREAM.modelDownload,
    ModelDownloadEnvelopeSchema,
    async (_, send, signal) => {
      await downloadModel(
        (receivedBytes, totalBytes) =>
          send({ type: "progress", receivedBytes, totalBytes }),
        signal,
      );
      send({ type: "done" });
    },
    (message) => ({ type: "error", message }),
  );

  registerStream<OllamaPullEnvelope, OllamaPullChunk>(
    IPC_STREAM.ollamaPull,
    OllamaPullEnvelopeSchema,
    ({ model }, send, signal) => pullOllamaModel(model, send, signal),
    (message, error) => ({
      type: "error",
      message,
      code: error instanceof OllamaUnreachableError ? "unreachable" : "error",
    }),
  );
}
