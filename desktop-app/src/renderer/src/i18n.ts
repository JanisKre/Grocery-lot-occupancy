import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { LANGUAGES, type Language } from "@shared/types";
import de from "./locales/de.json";
import en from "./locales/en.json";
import fr from "./locales/fr.json";

/**
 * The three interface languages, bundled statically. The app starts in
 * English and switches to the language of the settings (App.tsx); the main
 * process takes the system's language at the first start.
 */
void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    de: { translation: de },
    fr: { translation: fr },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  returnNull: false,
});

/** The interface language, as files and save dialogs take it. */
export function uiLanguage(): Language {
  return LANGUAGES.find((l) => i18n.language?.startsWith(l)) ?? "en";
}

// Screen readers pick the pronunciation from <html lang>.
function syncDocumentLanguage(language: string): void {
  if (typeof document !== "undefined") document.documentElement.lang = language;
}
syncDocumentLanguage(i18n.language);
i18n.on("languageChanged", syncDocumentLanguage);

export default i18n;

/** The interface languages, each named in itself. */
export const UI_LANGUAGES = [
  { value: "en", label: "English" },
  { value: "de", label: "Deutsch" },
  { value: "fr", label: "Français" },
] as const;
