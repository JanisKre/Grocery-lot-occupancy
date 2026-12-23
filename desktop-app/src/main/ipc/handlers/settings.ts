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
import { newSettingsHosts } from "@shared/settings-hosts";
import {
  confirmLanguage,
  confirmNatively,
  listed,
  type ConfirmTexts,
} from "../../native-confirm";
import { handle, mainWindow } from "../handle";

/** Asked before an address on a server the settings did not name is saved. */
const newHostText = (hosts: string): ConfirmTexts => ({
  en: {
    message: "Allow the app to contact a new server?",
    detail: `${hosts}\n\nThe settings name this server for the first time. The app will send requests there (map sections, questions to the AI with figures of the watchlist, or image tiles) and the window may load images from it. Go ahead only if you entered this address yourself.`,
    buttons: ["Cancel", "Allow and save"],
  },
  de: {
    message: "Darf die App einen neuen Server ansprechen?",
    detail: `${hosts}\n\nDie Einstellungen nennen diesen Server zum ersten Mal. Die App sendet Anfragen dorthin (Kartenausschnitte, Fragen an die KI mit Zahlen der Watchlist oder Bildkacheln), und das Fenster darf Bilder von dort laden. Fahre nur fort, wenn du diese Adresse selbst eingegeben hast.`,
    buttons: ["Abbrechen", "Erlauben und speichern"],
  },
  fr: {
    message: "Autoriser l’application à contacter un nouveau serveur ?",
    detail: `${hosts}\n\nLes paramètres nomment ce serveur pour la première fois. L’application y enverra des requêtes (portions de carte, questions à l’IA avec des chiffres de la liste de suivi, ou tuiles d’images) et la fenêtre pourra en charger des images. Ne continuez que si vous avez saisi cette adresse vous-même.`,
    buttons: ["Annuler", "Autoriser et enregistrer"],
  },
});

/**
 * Settings and the key store (keys go in, never out), plus the AI provider
 * setup: connection test, model list, local runtimes, Hugging Face search.
 */
export function registerSettingsHandlers(): void {
  handle(IPC.getSettings, () => getSettings());
  handle(IPC.setSettings, async ({ settings }) => {
    // The window is untrusted, and an address saved here widens where the
    // app may send data: a server named for the first time is confirmed in
    // a native dialog. Declined, nothing of the update is saved.
    const added = newSettingsHosts(getSettings(), settings);
    if (
      added.length > 0 &&
      !(await confirmNatively(
        mainWindow(),
        newHostText(listed(added))[confirmLanguage()],
      ))
    )
      return getSettings();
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
