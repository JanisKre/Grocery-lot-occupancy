/**
 * Links the app hands to the system: `https:` and `mailto:` only.
 *
 * A plain `http:` address (store websites from OpenStreetMap often are)
 * is opened as `https:` on the same host and path; everything else
 * (`http:` to a local or private host, `file:`, `tel:`, custom schemes) is
 * refused.
 */
export function externalUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol === "mailto:") return url.href;
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (url.protocol === "http:") {
    url.protocol = "https:";
    // An explicit port 80 belonged to plain HTTP.
    if (url.port === "80") url.port = "";
  }
  return url.href;
}

/**
 * Sites the app itself links to: the project, the map's credit, the local
 * model runtime and its models, the price providers' sign-up pages. A link
 * to one of them opens at once. Any other address is shown to the user
 * first (see `EXTERNAL_LINK_TEXT`): the window's content is not trusted,
 * and an address can carry data out in its path or query.
 */
const KNOWN_EXTERNAL_HOSTS: ReadonlySet<string> = new Set([
  "github.com",
  "www.openstreetmap.org",
  "ollama.com",
  "huggingface.co",
  "twelvedata.com",
  "eodhd.com",
]);

/** Whether `target` (a result of `externalUrl`) opens without asking. */
export function isKnownExternalUrl(target: string): boolean {
  try {
    const url = new URL(target);
    return (
      url.protocol === "https:" &&
      url.port === "" &&
      KNOWN_EXTERNAL_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

/** Longest address shown in the question; the rest is cut, visibly. */
const SHOWN_URL_MAX_CHARS = 300;

export function shownExternalUrl(target: string): string {
  return target.length > SHOWN_URL_MAX_CHARS
    ? `${target.slice(0, SHOWN_URL_MAX_CHARS)}…`
    : target;
}

/** The question before an address outside the list above is opened. */
export const EXTERNAL_LINK_TEXT = {
  en: {
    message: "Open this address outside the app?",
    buttons: ["Cancel", "Open"],
  },
  de: {
    message: "Diese Adresse außerhalb der App öffnen?",
    buttons: ["Abbrechen", "Öffnen"],
  },
  fr: {
    message: "Ouvrir cette adresse en dehors de l’application ?",
    buttons: ["Annuler", "Ouvrir"],
  },
} as const;
