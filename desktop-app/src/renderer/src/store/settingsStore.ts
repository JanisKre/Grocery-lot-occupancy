import { create } from "zustand";
import type { Settings, SettingsUpdate } from "@shared/types";
import type { IpcResponse } from "@shared/ipc-schema";
import i18n from "@renderer/i18n";

export type ModelStatus = IpcResponse["model:status"];

/** The app's settings and whether the vehicle detection model is there. */
interface SettingsState {
  /** Null until loaded. */
  settings: Settings | null;
  model: ModelStatus | null;
  load: () => Promise<void>;
  update: (partial: SettingsUpdate) => Promise<void>;
  /** Takes over settings another call returned. */
  put: (settings: Settings) => void;
  checkModel: () => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: null,
  model: null,
  load: async () => get().put(await window.api.getSettings()),
  update: async (partial) => get().put(await window.api.setSettings(partial)),
  put: (settings) => {
    set({ settings });
    if (settings?.language && settings.language !== i18n.language)
      void i18n.changeLanguage(settings.language);
  },
  checkModel: async () => {
    try {
      set({ model: await window.api.modelStatus() });
    } catch (error) {
      console.warn("Model status unavailable:", error);
    }
  },
}));
