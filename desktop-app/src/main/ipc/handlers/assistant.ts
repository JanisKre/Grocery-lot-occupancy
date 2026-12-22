import { IPC } from "@shared/ipc-channels";
import { clearAiLog, getAiLogEntry, listAiLog } from "../../db/ai-log.repo";
import {
  deleteConversation,
  listConversations,
  loadConversation,
  saveConversation,
} from "../../db/conversations.repo";
import { exportAiLog } from "../../services/ai/ai-log-export.service";
import { rememberExport } from "../../services/io/exported-files";
import { handle, mainWindow } from "../handle";

/** Stored conversations and the AI record book. Streams: `./streams.ts`. */
export function registerAssistantHandlers(): void {
  handle(IPC.listConversations, () => listConversations());
  handle(IPC.loadConversation, ({ id }) => loadConversation(id));
  handle(IPC.saveConversation, ({ conversation }) => {
    saveConversation(conversation);
    return { ok: true };
  });
  handle(IPC.deleteConversation, ({ id }) => {
    deleteConversation(id);
    return { ok: true };
  });

  handle(IPC.aiLogList, ({ offset }) => listAiLog(offset));
  handle(IPC.aiLogGet, ({ id }) => getAiLogEntry(id));
  handle(IPC.aiLogClear, () => {
    clearAiLog();
    return { ok: true };
  });
  handle(IPC.aiLogExport, async ({ format }) => ({
    path: rememberExport(await exportAiLog(mainWindow(), format)),
  }));
}
