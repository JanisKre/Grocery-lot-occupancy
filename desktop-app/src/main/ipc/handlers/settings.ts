import { IPC } from "@shared/ipc-channels";
import {
  getGgufFiles,
  searchGgufModels,
} from "../../services/ai/huggingface.service";
import {
  detectLocalRuntimes,
  listLlmModels,
  testLlmConnection,
} from "../../services/ai/llm-setup";
import {
  deleteLlmApiKey,
  getSettings,
  setLlmApiKey,
  setSettings,
} from "../../services/core/settings.service";
import { configureCustomOverpass } from "../../services/lots/overpass-client";
import { handle } from "../handle";

/**
 * Settings and the key store (keys go in, never out), plus the AI provider
 * setup: connection test, model list, local runtimes, Hugging Face search.
 */
export function registerSettingsHandlers(): void {
  handle(IPC.getSettings, () => getSettings());
  handle(IPC.setSettings, ({ settings }) => {
    const saved = setSettings(settings);
    configureCustomOverpass(saved.overpassUrl);
    return saved;
  });
  handle(IPC.setLlmApiKey, ({ provider, apiKey }) => {
    setLlmApiKey(provider, apiKey);
    return { ok: true };
  });
  handle(IPC.deleteLlmApiKey, ({ provider }) => {
    deleteLlmApiKey(provider);
    return { ok: true };
  });

  handle(IPC.llmTestConnection, () => testLlmConnection());
  handle(IPC.llmListModels, () => listLlmModels());
  handle(IPC.llmDetectLocal, () => detectLocalRuntimes());
  handle(IPC.hfSearchModels, ({ query, sort }) =>
    searchGgufModels(query, sort),
  );
  handle(IPC.hfModelFiles, ({ repoId }) => getGgufFiles(repoId));
}
