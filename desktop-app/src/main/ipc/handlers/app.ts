import { app, BrowserWindow, dialog, session } from "electron";
import { IPC } from "@shared/ipc-channels";
import { closeDb } from "../../db/database";
import {
  createBackup,
  requestRestore,
} from "../../services/core/backup.service";
import { answerProxyAuth } from "../../services/core/proxy-auth.service";
import { scheduleDataReset } from "../../services/core/data-reset.service";
import { installedModel } from "../../services/imagery/detection.service";
import { modelsDir } from "../../services/imagery/detection/model-files";
import { exportDiagnostics } from "../../services/core/diagnostics.service";
import { rememberExport } from "../../services/io/exported-files";
import { clearGeocodingCache } from "../../services/search/geocoding.service";
import { MODEL_RELEASE } from "@shared/model-release";
import { getPolicyStatus } from "../../services/core/policy.service";
import { getSettings } from "../../services/core/settings.service";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  installUpdate,
} from "../../services/core/update.service";
import { handle, mainWindow } from "../handle";

/**
 * The app itself: detection model status, updates, diagnostics, data reset,
 * policy, backup and caches.
 */
export function registerAppHandlers(): void {
  handle(IPC.modelStatus, () => {
    const model = installedModel();
    return {
      available: model != null,
      name: model?.name ?? null,
      isReleaseModel: model?.isReleaseModel ?? false,
      installDir: modelsDir(),
      downloadConfigured: MODEL_RELEASE.url.length > 0,
    };
  });

  handle(IPC.updateStatus, () => getUpdateStatus());
  handle(IPC.updateCheck, () => checkForUpdates());
  handle(IPC.updateDownload, () => downloadUpdate());
  handle(IPC.updateInstall, () => ({ ok: installUpdate() }));

  handle(IPC.diagnosticsExport, async () => ({
    path: await exportDiagnostics(mainWindow()),
  }));
  handle(IPC.dataResetAll, async () => {
    // The window is untrusted: the main process asks once more itself, in
    // a native dialog the page cannot click or fake.
    if (!(await confirmDataReset(mainWindow()))) return { ok: false };
    // The files go on the next start, before anything opens them (see
    // data-reset.service.ts); Chromium's own storage is cleared right away.
    scheduleDataReset(app.getPath("userData"));
    await session.defaultSession.clearStorageData();
    await session.defaultSession.clearCache();
    console.warn("Deleting all local data on restart, as requested.");
    setTimeout(() => {
      closeDb();
      app.relaunch();
      app.exit(0);
    }, 200);
    return { ok: true };
  });

  handle(IPC.policyGet, () => getPolicyStatus());
  handle(IPC.backupCreate, async () => ({
    path: rememberExport(await createBackup(mainWindow())),
  }));
  // The main process asks once more in a native dialog (backup.service.ts).
  handle(IPC.backupRestore, () => requestRestore(mainWindow()));
  handle(IPC.geocodingCacheClear, () => ({ removed: clearGeocodingCache() }));
  // An unknown or late id answers nothing (proxy-auth.service.ts).
  handle(IPC.proxyAuthAnswer, ({ id, answer }) => ({
    ok: answerProxyAuth(id, answer),
  }));
}

const DATA_RESET_TEXT = {
  de: {
    message: "Alle lokalen Daten löschen?",
    detail:
      "Watchlists, gezählte Bilder, Kursreihen, Gespräche, Einstellungen, gespeicherte API-Schlüssel, Caches und Protokolle werden gelöscht, die App startet neu. Auch das Studienprotokoll geht verloren: Danach weiß niemand mehr, welcher Prüfzeitraum schon geöffnet war. Das lässt sich nicht rückgängig machen.",
    buttons: ["Abbrechen", "Alles löschen"],
  },
  en: {
    message: "Delete all local data?",
    detail:
      "Watchlists, counted images, price series, conversations, settings, saved API keys, caches and logs are deleted and the app restarts. The study record goes too: nothing will show afterwards which held-out periods were already opened. This cannot be undone.",
    buttons: ["Cancel", "Delete everything"],
  },
  fr: {
    message: "Supprimer toutes les données locales ?",
    detail:
      "Les listes de suivi, images comptées, séries de cours, conversations, paramètres, clés API enregistrées, caches et journaux sont supprimés et l’application redémarre. Le journal de l’étude disparaît aussi : plus rien n’indiquera quelles périodes réservées ont déjà été ouvertes. Action irréversible.",
    buttons: ["Annuler", "Tout supprimer"],
  },
} as const;

/** Native confirmation of "delete all data"; Cancel is the default. */
async function confirmDataReset(win: BrowserWindow | null): Promise<boolean> {
  let language: keyof typeof DATA_RESET_TEXT = "en";
  try {
    const chosen = getSettings().language;
    if (chosen === "de" || chosen === "fr") language = chosen;
  } catch {
    // Unreadable settings: ask in English.
  }
  const text = DATA_RESET_TEXT[language];
  const options = {
    type: "warning" as const,
    message: text.message,
    detail: text.detail,
    buttons: [...text.buttons],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } = win
    ? await dialog.showMessageBox(win, options)
    : await dialog.showMessageBox(options);
  return response === 1;
}
