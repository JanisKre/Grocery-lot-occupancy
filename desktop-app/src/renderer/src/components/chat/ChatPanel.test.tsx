// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { LlmStreamChunk, LlmStreamRequest } from "@shared/ipc-schema";
import type { Settings } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useConversationStore } from "@renderer/store/conversationStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { ChatPanel } from "./ChatPanel";

beforeEach(() => {
  useConversationStore.setState(useConversationStore.getInitialState(), true);
  useWatchlistStore.setState({ active: null });
});

function mount(settings: Partial<Settings>): {
  answer: (chunk: LlmStreamChunk) => void;
  api: ReturnType<typeof renderWithProviders>["api"];
} {
  useSettingsStore.setState({ settings: settings as Settings });
  let push: (chunk: LlmStreamChunk) => void = () => undefined;
  const { api } = renderWithProviders(
    <MemoryRouter>
      <ChatPanel />
    </MemoryRouter>,
    {
      api: {
        listConversations: async () => [],
        saveConversation: async () => undefined,
        llmStream: (_: LlmStreamRequest, onChunk: typeof push) => {
          push = onChunk;
          return () => undefined;
        },
      } as never,
    },
  );
  return { api, answer: (chunk) => act(() => push(chunk)) };
}

describe("ChatPanel", () => {
  it("points to the settings while no provider is set up", () => {
    mount({});
    expect(screen.getByText("The assistant is not set up")).toBeTruthy();
    expect(
      (screen.getByLabelText("Your question") as HTMLTextAreaElement).disabled,
    ).toBe(true);
  });

  it("asks, shows the answer and stores the conversation", async () => {
    const { api, answer } = mount({
      llm: { provider: "local", model: "m" } as never,
    });
    fireEvent.click(
      screen.getByRole("button", { name: /What is missing for a result/ }),
    );
    expect(api.llmStream.mock.lastCall?.[0]).toMatchObject({
      watchlistId: null,
      messages: [{ role: "user" }],
    });
    answer({ type: "token", token: "Prices are missing." } as LlmStreamChunk);
    answer({ type: "done", model: "m" } as LlmStreamChunk);
    expect(await screen.findByText("Prices are missing.")).toBeTruthy();
    await waitFor(() =>
      expect(
        useConversationStore.getState().messages.map((m) => m.role),
      ).toEqual(["user", "assistant"]),
    );
    expect(api.saveConversation).toHaveBeenCalled();
  });
});
