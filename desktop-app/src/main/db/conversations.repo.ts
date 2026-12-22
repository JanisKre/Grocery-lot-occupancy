import { z } from "zod";
import {
  ChatMessageSchema,
  type Conversation,
  type ConversationSummary,
} from "@shared/types";
import { getDb, safeJson } from "./database";

/** Conversations with the assistant; messages are stored as JSON. */

export function listConversations(): ConversationSummary[] {
  return getDb()
    .prepare(
      `SELECT id, name, created_at AS createdAt, updated_at AS updatedAt
         FROM conversations ORDER BY updated_at DESC`,
    )
    .all() as ConversationSummary[];
}

/** Null: unknown, or its messages cannot be read. */
export function loadConversation(id: string): Conversation | null {
  const row = getDb()
    .prepare(
      `SELECT id, name, created_at AS createdAt, updated_at AS updatedAt, data
         FROM conversations WHERE id = ?`,
    )
    .get(id) as (ConversationSummary & { data: string }) | undefined;
  if (!row) return null;
  const { data, ...summary } = row;
  const messages = z.array(ChatMessageSchema).safeParse(safeJson(data));
  return messages.success ? { ...summary, messages: messages.data } : null;
}

export function saveConversation(conversation: Conversation): void {
  getDb()
    .prepare(
      `INSERT INTO conversations (id, name, created_at, updated_at, data)
       VALUES (@id, @name, @createdAt, @updatedAt, @data)
       ON CONFLICT(id) DO UPDATE SET
         name = @name, updated_at = @updatedAt, data = @data`,
    )
    .run({
      id: conversation.id,
      name: conversation.name,
      createdAt: conversation.createdAt,
      updatedAt: new Date().toISOString(),
      data: JSON.stringify(conversation.messages),
    });
}

export function deleteConversation(id: string): void {
  getDb().prepare("DELETE FROM conversations WHERE id = ?").run(id);
}
