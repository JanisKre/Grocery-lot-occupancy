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

/** The language chosen before, else the first of the browser's we have. */
export function initialLanguage(): Language {
  const wanted = [localStorage.getItem(STORAGE_KEY), ...navigator.languages];
  for (const tag of wanted) {
    const known = LANGUAGES.find((l) => tag?.toLowerCase().startsWith(l));
    if (known) return known;
  }
  return "en";
}

export function storeLanguage(language: Language): void {
  localStorage.setItem(STORAGE_KEY, language);
}
