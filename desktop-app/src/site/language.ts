import type { Language } from "@shared/types";

/**
 * The languages, each named in itself. Not the app's LANGUAGES: that would
 * load its schemas with the page.
 */
export const LANGUAGE_NAMES = {
  en: "English",
  de: "Deutsch",
  fr: "Français",
} as const satisfies Record<Language, string>;
export const LANGUAGES = Object.keys(LANGUAGE_NAMES) as Language[];

const STORAGE_KEY = "glo-site-language";

/** English, unless the visitor chose another language before. */
export function initialLanguage(): Language {
  const stored = localStorage.getItem(STORAGE_KEY);
  return LANGUAGES.find((l) => l === stored) ?? "en";
}

export function storeLanguage(language: Language): void {
  localStorage.setItem(STORAGE_KEY, language);
}
