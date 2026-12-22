import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowUp, MessageSquare, Plus, Square, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LLM_STREAM_MAX_MESSAGES } from "@shared/ipc-schema/streams";
import { isLlmConfigured } from "@shared/llm-config";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Textarea } from "@renderer/components/ui/textarea";
import { errorReason, notify } from "@renderer/lib/notify";
import { useLlmStream } from "@renderer/lib/useLlmStream";
import { useConversationStore } from "@renderer/store/conversationStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { ConversationPicker } from "./ConversationPicker";
import { MessageBubble } from "./MessageBubble";

const QUESTION_MAX = 8_000;
const EXAMPLES = ["fullest", "missing", "method"] as const;

/**
 * The assistant beside the page. It answers questions about the open
 * watchlist and reads only: the main process adds the figures itself and
 * leaves held-out returns out.
 */
export function ChatPanel(): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setView = useViewStore((s) => s.set);
  const settings = useSettingsStore((s) => s.settings);
  const watchlistId = useWatchlistStore((s) => s.active?.id ?? null);
  const conversation = useConversationStore();
  const { messages, append, persist, dropLastAnswer, startNew, loadList } =
    conversation;
  const stream = useLlmStream();
  const [question, setQuestion] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const ready = settings == null || isLlmConfigured(settings.llm);

  useEffect(() => {
    void loadList().catch(notify.failed);
  }, [loadList]);

  // The finished answer moves from the stream into the conversation.
  const { reset } = stream;
  const finish = useEffectEvent((text: string, model: string | null) => {
    append({ role: "assistant", content: text, ...(model ? { model } : {}) });
    reset();
    void persist().catch(notify.failed);
  });
  useEffect(() => {
    if (!stream.streaming && stream.text) finish(stream.text, stream.model);
  }, [stream.streaming, stream.text, stream.model]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, stream.text, stream.error]);

  function send(): void {
    stream.start({
      messages: useConversationStore
        .getState()
        .messages.slice(-LLM_STREAM_MAX_MESSAGES),
      watchlistId,
    });
  }

  function ask(text: string): void {
    const content = text.trim();
    if (!content || stream.streaming) return;
    append({ role: "user", content });
    setQuestion("");
    void persist().catch(notify.failed);
    send();
  }

  return (
    <aside
      aria-label={t("shell.assistant")}
      className="flex w-96 shrink-0 flex-col border-l bg-card"
    >
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        <ConversationPicker />
        <HintButton
          variant="ghost"
          size="icon-sm"
          aria-label={t("chat.new")}
          disabled={messages.length === 0}
          onClick={() => {
            stream.reset();
            startNew();
          }}
        >
          <Plus />
        </HintButton>
        <HintButton
          variant="ghost"
          size="icon-sm"
          aria-label={t("common.close")}
          onClick={() => setView({ chatOpen: false })}
        >
          <X />
        </HintButton>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {!ready ? (
          <EmptyState
            compact
            icon={MessageSquare}
            title={t("chat.setupTitle")}
            description={t("chat.setupText")}
            action={
              <Button
                size="sm"
                onClick={() => void navigate("/settings?section=ai")}
              >
                {t("chat.setup")}
              </Button>
            }
          />
        ) : (
          messages.length === 0 && (
            <EmptyState
              compact
              icon={MessageSquare}
              title={t("chat.emptyTitle")}
              description={t("chat.emptyText")}
              action={EXAMPLES.map((example) => (
                <Button
                  key={example}
                  variant="outline"
                  size="sm"
                  className="h-auto w-full justify-start py-1.5 text-left font-normal whitespace-normal"
                  onClick={() => ask(t(`chat.example.${example}`))}
                >
                  {t(`chat.example.${example}`)}
                </Button>
              ))}
            />
          )
        )}
        {messages.map((message, index) => {
          const latest = index === messages.length - 1;
          return (
            <MessageBubble
              key={index}
              role={message.role}
              content={message.content}
              model={message.model}
              latest={latest}
              onRegenerate={
                latest && !stream.streaming
                  ? () => {
                      dropLastAnswer();
                      send();
                    }
                  : undefined
              }
            />
          );
        })}
        {(stream.streaming || stream.text) && (
          <MessageBubble role="assistant" content={stream.text} pending />
        )}
        {stream.error && (
          <Alert variant="destructive">
            <AlertDescription>
              {errorReason(stream.error)}
              <Button
                variant="outline"
                size="xs"
                className="mt-2 block"
                onClick={send}
              >
                {t("common.retry")}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <div ref={end} />
      </div>
      <form
        className="space-y-1.5 border-t p-3"
        onSubmit={(event) => {
          event.preventDefault();
          ask(question);
        }}
      >
        <div className="relative">
          <Textarea
            rows={2}
            className="max-h-40 resize-none pr-11"
            value={question}
            maxLength={QUESTION_MAX}
            disabled={!ready}
            aria-label={t("chat.question")}
            placeholder={t("chat.question")}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                ask(question);
              }
            }}
          />
          {stream.streaming ? (
            <HintButton
              type="button"
              size="icon-sm"
              className="absolute right-2 bottom-2"
              aria-label={t("common.stop")}
              onClick={stream.cancel}
            >
              <Square />
            </HintButton>
          ) : (
            <HintButton
              type="submit"
              size="icon-sm"
              className="absolute right-2 bottom-2"
              disabled={!ready || !question.trim()}
              aria-label={t("chat.send")}
            >
              <ArrowUp />
            </HintButton>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("chat.note")}</p>
      </form>
    </aside>
  );
}
