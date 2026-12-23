import { BrowserWindow, dialog } from "electron";
import { getSettings } from "./services/core/settings.service";

/**
 * A question the main process asks itself, in a native dialog.
 *
 * The window is untrusted: a confirmation shown by the page can be clicked
 * or skipped by whatever runs in the page. What cannot be undone, or opens
 * a new way out of the app, is therefore confirmed here once more, where
 * the page can neither answer nor fake the question. Cancel is the default.
 */

export type ConfirmLanguage = "en" | "de" | "fr";

export interface ConfirmText {
  message: string;
  detail: string;
  /** Cancel first, then the button that goes ahead. */
  buttons: readonly [string, string];
}

export type ConfirmTexts = Record<ConfirmLanguage, ConfirmText>;

export function confirmLanguage(): ConfirmLanguage {
  try {
    const chosen = getSettings().language;
    if (chosen === "de" || chosen === "fr") return chosen;
  } catch {
    // Unreadable settings: ask in English.
  }
  return "en";
}

/** Longest list of names (hosts, tickers) a question spells out. */
const LISTED_MAX = 20;

/** "a, b, c", cut visibly when it is long. */
export function listed(items: readonly string[]): string {
  const shown = items.slice(0, LISTED_MAX).join(", ");
  return items.length > LISTED_MAX ? `${shown}, …` : shown;
}

/** True only when the user chose the second button. */
export async function confirmNatively(
  win: BrowserWindow | null,
  text: ConfirmText,
): Promise<boolean> {
  const options = {
    type: "warning" as const,
    message: text.message,
    detail: text.detail,
    buttons: [...text.buttons],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } =
    win && !win.isDestroyed()
      ? await dialog.showMessageBox(win, options)
      : await dialog.showMessageBox(options);
  return response === 1;
}
