/** Chat messages and stored conversations. */
import { z } from "zod";
import { IdSchema } from "./store";

/** Longest single chat message (question or answer) that is stored or sent. */
export const CHAT_MESSAGE_MAX_CHARS = 200_000;

export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  /** Bounded: a pasted file of megabytes is not a chat message. */
  content: z.string().max(CHAT_MESSAGE_MAX_CHARS),
  /**
   * The model that wrote an assistant answer, as the provider reported it
   * (or as configured when it reported none). Kept with the conversation
   * so an answer can be traced to its model; never sent to a provider.
   */
  model: z.string().max(200).optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ConversationSchema = z.object({
  id: IdSchema,
  name: z.string().max(300),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  messages: z.array(ChatMessageSchema).max(5_000),
});
export type Conversation = z.infer<typeof ConversationSchema>;

export const ConversationSummarySchema = ConversationSchema.omit({
  messages: true,
});
export type ConversationSummary = z.infer<typeof ConversationSummarySchema>;
