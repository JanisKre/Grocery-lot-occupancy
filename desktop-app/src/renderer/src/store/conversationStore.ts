import { create } from "zustand";
import type { ChatMessage, ConversationSummary } from "@shared/types";

/**
 * The assistant's conversations: the list of stored ones and the messages
 * of the open one. The main process stores them; only the open conversation
 * is held here in full.
 */

/** Name of a conversation nobody asked anything in yet. */
export const NEW_CONVERSATION = "";

interface ConversationState {
  list: ConversationSummary[];
  activeId: string | null;
  activeName: string;
  activeCreatedAt: string | null;
  messages: ChatMessage[];

  loadList: () => Promise<void>;
  select: (id: string) => Promise<void>;
  startNew: () => void;
  append: (message: ChatMessage) => void;
  /** Drops the answers after the last question ("answer again"). */
  dropLastAnswer: () => void;
  /** Renames the open conversation. */
  rename: (name: string) => Promise<void>;
  /** Stores the open conversation. */
  persist: () => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** The first question as the title, cut at a word. */
export function titleOf(messages: readonly ChatMessage[]): string {
  const question = messages.find((m) => m.role === "user")?.content ?? "";
  const line = question.replace(/\s+/g, " ").trim();
  if (line.length <= 48) return line;
  return `${line.slice(0, 48).replace(/\s\S*$/, "")}…`;
}

const BLANK = {
  activeId: null,
  activeName: NEW_CONVERSATION,
  activeCreatedAt: null,
  messages: [] as ChatMessage[],
};

export const useConversationStore = create<ConversationState>((set, get) => ({
  list: [],
  ...BLANK,

  loadList: async () => set({ list: await window.api.listConversations() }),
  select: async (id) => {
    const conversation = await window.api.loadConversation({ id });
    if (!conversation) return;
    set({
      activeId: conversation.id,
      activeName: conversation.name,
      activeCreatedAt: conversation.createdAt,
      messages: conversation.messages,
    });
  },
  startNew: () => set({ ...BLANK, activeId: crypto.randomUUID() }),
  append: (message) => set((s) => ({ messages: [...s.messages, message] })),
  dropLastAnswer: () =>
    set((s) => ({
      messages: s.messages.slice(
        0,
        s.messages.map((m) => m.role).lastIndexOf("user") + 1,
      ),
    })),
  rename: async (name) => {
    if (!name.trim()) return;
    set({ activeName: name.trim() });
    await get().persist();
  },
  persist: async () => {
    const { activeId, activeName, activeCreatedAt, messages } = get();
    if (messages.length === 0) return;
    const now = new Date().toISOString();
    const conversation = {
      id: activeId ?? crypto.randomUUID(),
      name: activeName || titleOf(messages),
      createdAt: activeCreatedAt ?? now,
      updatedAt: now,
      messages,
    };
    set({
      activeId: conversation.id,
      activeName: conversation.name,
      activeCreatedAt: conversation.createdAt,
    });
    await window.api.saveConversation({ conversation });
    await get().loadList();
  },
  remove: async (id) => {
    await window.api.deleteConversation({ id });
    if (get().activeId === id) set(BLANK);
    await get().loadList();
  },
}));
