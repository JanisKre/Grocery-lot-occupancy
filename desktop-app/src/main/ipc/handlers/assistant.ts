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
import {
  confirmLanguage,
  confirmNatively,
  type ConfirmTexts,
} from "../../native-confirm";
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
  handle(IPC.aiLogClear, async () => {
    // The record of what was sent to an AI is evidence: emptying it is
    // confirmed in a native dialog, not by the window alone.
    if (
      !(await confirmNatively(mainWindow(), CLEAR_LOG_TEXT[confirmLanguage()]))
    )
      return { ok: false };
    clearAiLog();
    return { ok: true };
  });
  handle(IPC.aiLogExport, async ({ format }) => ({
    path: rememberExport(await exportAiLog(mainWindow(), format)),
  }));
}

const CLEAR_LOG_TEXT: ConfirmTexts = {
  en: {
    message: "Empty the AI log?",
    detail:
      "Every entry about what was sent to an AI and what it answered is deleted. This cannot be undone.",
    buttons: ["Cancel", "Empty the log"],
  },
  de: {
    message: "KI-Protokoll leeren?",
    detail:
      "Alle Einträge darüber, was an eine KI gesendet wurde und was sie geantwortet hat, werden gelöscht. Das lässt sich nicht rückgängig machen.",
    buttons: ["Abbrechen", "Protokoll leeren"],
  },
  fr: {
    message: "Vider le journal de l’IA ?",
    detail:
      "Toutes les entrées sur ce qui a été envoyé à une IA et sur ses réponses sont supprimées. Action irréversible.",
    buttons: ["Annuler", "Vider le journal"],
  },
};
