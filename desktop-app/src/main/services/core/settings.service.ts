import { app, safeStorage } from "electron";
import {
  PriceProviderSchema,
  SettingsSchema,
  type Language,
  type LlmProvider,
  type PriceProvider,
  type Settings,
  type SettingsUpdate,
} from "@shared/types";
import { validateTileTemplate } from "@shared/tile-template";
import { validateOverpassUrl } from "@shared/overpass-url";
import {
  OFFICIAL_LLM_BASE_URLS,
  isLoopbackUrl,
  isSecureLlmBaseUrl,
  llmEndpointOrigin,
  urlOrigin,
} from "@shared/llm-config";
import type { LlmCapabilities } from "@shared/llm-capabilities";
import { getDb, safeJson } from "../../db/database";
import { LLM_KEY_PREFIX, PRICE_KEY_PREFIX } from "../../db/secret-settings";
import { environmentKeysAllowed } from "./policy.service";

/**
 * The settings, stored as JSON in the settings table. API keys are encrypted
 * with the system's key store (safeStorage) and never reach the window,
 * which only learns whether one is stored.
 */

const SETTINGS_KEY = "app.settings";

/** The system's language where the app speaks it, else English. */
function systemLanguage(): Language {
  const code = app.getLocale().slice(0, 2).toLowerCase();
  return code === "de" || code === "fr" ? code : "en";
}

/** The stored settings; a damaged row must not keep the app from starting. */
function readStored(): Settings {
  const text = getPlain(SETTINGS_KEY);
  const parsed = SettingsSchema.safeParse(text == null ? {} : safeJson(text));
  return text != null && parsed.success
    ? parsed.data
    : { ...SettingsSchema.parse({}), language: systemLanguage() };
}

function writeStored(settings: Settings): Settings {
  const { hasPriceApiKey: _price, ...rest } = settings;
  const stored = SettingsSchema.parse(rest);
  // Whether a key exists is computed on every read, never stored.
  if (stored.llm) delete stored.llm.hasApiKey;
  setPlain(SETTINGS_KEY, JSON.stringify(stored));
  return withKeyPresence(stored);
}

export function getSettings(): Settings {
  return withKeyPresence(readStored());
}

/** Applies an update: absent keys stay, null removes an optional value. */
export function setSettings(update: SettingsUpdate): Settings {
  const next: Record<string, unknown> = { ...readStored() };
  for (const [key, value] of Object.entries(checkedAddresses(update))) {
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return writeStored(SettingsSchema.parse(next));
}

/** Keeps what "Test connection" found out about the configured model. */
export function setLlmCapabilities(llmCapabilities: LlmCapabilities): void {
  writeStored({ ...readStored(), llmCapabilities });
}

/**
 * The addresses the main process will fetch, checked before they are saved
 * so the user sees why one is refused; an empty text removes the value.
 */
function checkedAddresses(update: SettingsUpdate): SettingsUpdate {
  const next = { ...update };
  if (next.customTileUrl != null) {
    if (next.customTileUrl.trim() === "") next.customTileUrl = null;
    else {
      const check = validateTileTemplate(next.customTileUrl);
      if (!check.ok)
        throw new Error(`Invalid tile template (${check.problem})`);
      next.customTileUrl = check.template;
    }
  }
  if (next.datedImagery)
    next.datedImagery = next.datedImagery.map((entry) => {
      const check = validateTileTemplate(entry.url);
      if (!check.ok)
        throw new Error(`Invalid tile template (${check.problem})`);
      return { ...entry, url: check.template };
    });
  // What was stated about a source goes with the source.
  if (next.customTileUrl === null) next.customImagery = null;
  if (next.overpassUrl != null) {
    if (next.overpassUrl.trim() === "") next.overpassUrl = null;
    else {
      const check = validateOverpassUrl(next.overpassUrl);
      if (!check.ok)
        throw new Error(`Invalid Overpass server (${check.problem})`);
      next.overpassUrl = check.url;
    }
  }
  const baseUrl = next.llm?.baseUrl?.trim();
  if (baseUrl) assertLlmBaseUrl(baseUrl);
  return next;
}

/** An http(s) address without credentials, encrypted beyond this computer. */
function assertLlmBaseUrl(baseUrl: string): void {
  let url: URL | null;
  try {
    url = new URL(baseUrl);
  } catch {
    url = null;
  }
  if (!url || !["http:", "https:"].includes(url.protocol))
    throw new Error("Invalid AI base URL (http or https address expected)");
  // They would sit in the settings in clear text; keys have their store.
  if (url.username || url.password)
    throw new Error("Invalid AI base URL (must not contain credentials)");
  if (!isSecureLlmBaseUrl(url.toString()))
    throw new Error(
      "Invalid AI base URL (HTTPS required except on this computer)",
    );
}

/**
 * Fills the computed key flags. Only looks whether a key is stored:
 * decrypting at start-up would open the macOS Keychain before it is needed.
 */
function withKeyPresence(settings: Settings): Settings {
  return {
    ...settings,
    hasPriceApiKey: priceProvider() != null,
    ...(settings.llm
      ? {
          llm: {
            ...settings.llm,
            hasApiKey: hasLlmApiKey(
              settings.llm.provider,
              llmEndpointOrigin(settings.llm.provider, settings.llm.baseUrl),
            ),
          },
        }
      : {}),
  };
}

// --- Secrets via safeStorage ---------------------------------------------

export const KEYCHAIN_MISSING = "safeStorage (OS keychain) not available";
export const KEYCHAIN_WEAK =
  "No OS keyring found (Linux): secrets would be stored with a fixed password. Install and unlock a keyring (GNOME Keyring, KWallet) and restart the app.";

/**
 * Whether secrets can be encrypted with a key the OS protects. On Linux
 * without a keyring Electron falls back to `basic_text`, a fixed password
 * built into Chromium: anyone with the database could decrypt the keys.
 */
function assertKeychain(): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error(KEYCHAIN_MISSING);
  if (process.platform !== "linux") return;
  const backend = safeStorage.getSelectedStorageBackend?.();
  if (backend === "basic_text" || backend === "unknown") {
    throw new Error(KEYCHAIN_WEAK);
  }
}

function setSecret(key: string, value: string): void {
  assertKeychain();
  const enc = safeStorage.encryptString(value).toString("base64");
  setPlain(key, enc);
}

function setPlain(key: string, value: string): void {
  getDb()
    .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
    .run(key, value);
}

function getPlain(key: string): string | null {
  const row = getDb()
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function getSecret(key: string): string | null {
  const value = getPlain(key);
  if (value == null) return null;
  try {
    return safeStorage.decryptString(Buffer.from(value, "base64"));
  } catch {
    return null;
  }
}

function hasSecret(key: string): boolean {
  return (
    getDb()
      .prepare("SELECT 1 AS present FROM settings WHERE key = ?")
      .get(key) != null
  );
}

function deleteSecret(key: string): void {
  getDb().prepare("DELETE FROM settings WHERE key = ?").run(key);
}

// --- Key of the price provider -----------------------------------------------

const priceKeyName = (provider: PriceProvider): string =>
  `${PRICE_KEY_PREFIX}${provider}`;

/** One provider at a time: its key replaces that of the other. */
export function setPriceApiKey(provider: PriceProvider, apiKey: string): void {
  setSecret(priceKeyName(provider), apiKey.trim());
  for (const other of PriceProviderSchema.options)
    if (other !== provider) deleteSecret(priceKeyName(other));
}

export function deletePriceApiKey(): void {
  for (const provider of PriceProviderSchema.options)
    deleteSecret(priceKeyName(provider));
}

/** The provider whose key is stored. */
export function priceProvider(): PriceProvider | null {
  return (
    PriceProviderSchema.options.find((p) => hasSecret(priceKeyName(p))) ?? null
  );
}

export function getPriceApiKey(provider: PriceProvider): string | null {
  return getSecret(priceKeyName(provider));
}

/**
 * An API key from the environment, unless the machine-wide policy forbids
 * environment keys (`environmentKeys: false`). Every environment fallback
 * of this module goes through here.
 */
function envValue(name: string): string | null {
  if (!environmentKeysAllowed()) return null;
  return process.env[name]?.trim() || null;
}

// --- Keys of the AI providers ----------------------------------------------

function keyName(provider: LlmProvider): string {
  return `${LLM_KEY_PREFIX}${provider}`;
}

/** The origin a stored key was saved for (plain text, not a secret). */
function keyOriginName(provider: LlmProvider): string {
  return `${LLM_KEY_PREFIX}${provider}.origin`;
}

/** Where the provider's requests go with the current settings. */
function currentLlmOrigin(provider: LlmProvider): string | null {
  const llm = getSettings().llm;
  return llmEndpointOrigin(
    provider,
    llm?.provider === provider ? llm.baseUrl : undefined,
  );
}

/**
 * Stores the key for the provider's current endpoint. It is sent only to
 * that origin: a base URL changed later (by the user, an imported setting
 * or a compromised window) does not receive it.
 */
export function setLlmApiKey(provider: LlmProvider, apiKey: string): void {
  setSecret(keyName(provider), apiKey);
  const origin = currentLlmOrigin(provider);
  if (origin) setPlain(keyOriginName(provider), origin);
  else deleteSecret(keyOriginName(provider));
}

/**
 * Removes the stored key and the origin it was bound to. An environment
 * key (OPENAI_API_KEY, …) is not touched: it is not stored by the app.
 */
export function deleteLlmApiKey(provider: LlmProvider): void {
  deleteSecret(keyName(provider));
  deleteSecret(keyOriginName(provider));
}

/** The provider's official endpoint, or an address on this computer. */
function isTrustedOrigin(provider: LlmProvider, origin: string): boolean {
  if (isLoopbackUrl(origin)) return true;
  return (
    (provider === "openai" || provider === "claude") &&
    origin === urlOrigin(OFFICIAL_LLM_BASE_URLS[provider])
  );
}

/**
 * The key for a request to `endpoint`: the stored key if it was saved for
 * this origin, else an environment key that belongs there.
 */
export function getLlmApiKey(
  provider: LlmProvider,
  endpoint: string,
): string | null {
  const target = urlOrigin(endpoint);
  if (!target) return null;
  if (getPlain(keyOriginName(provider)) === target) {
    const stored = getSecret(keyName(provider));
    if (stored) return stored;
    // Not decryptable: fall back to the environment.
  }
  return envApiKey(provider, target);
}

function hasLlmApiKey(provider: LlmProvider, origin: string | null): boolean {
  if (!origin) return false;
  if (
    hasSecret(keyName(provider)) &&
    getPlain(keyOriginName(provider)) === origin
  )
    return true;
  return envApiKey(provider, origin) != null;
}

/**
 * Where the generic LLM_API_KEY may go: the address in LLM_BASE_URL when
 * that is set, else a proxy on this computer or the provider's official
 * endpoint. A remote proxy needs LLM_BASE_URL, so a base URL changed in
 * the settings never receives the key.
 */
function genericKeyMayGo(provider: LlmProvider, origin: string): boolean {
  const paired = urlOrigin(process.env.LLM_BASE_URL);
  if (paired) return origin === paired;
  return isTrustedOrigin(provider, origin);
}

/**
 * Environment fallback for the API key, so auth can run entirely via a
 * (proxy) env token. A vendor's variable is sent only where it belongs:
 * to the vendor's official endpoint, or to the address its companion
 * base-URL variable names (`ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`). The
 * generic `LLM_API_KEY` goes where genericKeyMayGo allows.
 */
function envApiKey(provider: LlmProvider, origin: string): string | null {
  // Local runtimes never get a key: a cloud token must not be sent to
  // whatever listens on a local port.
  if (provider === "local") return null;
  const generic = envValue("LLM_API_KEY");
  if (generic && genericKeyMayGo(provider, origin)) return generic;
  // A custom URL is whatever the user typed: a vendor's key from the
  // environment must never be sent there unasked.
  if (provider === "custom") return null;
  const vendor = {
    openai: { keys: ["OPENAI_API_KEY"], baseUrl: "OPENAI_BASE_URL" },
    claude: {
      keys: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
      baseUrl: "ANTHROPIC_BASE_URL",
    },
  }[provider];
  const allowed = new Set(
    [
      urlOrigin(OFFICIAL_LLM_BASE_URLS[provider]),
      urlOrigin(process.env[vendor.baseUrl]),
    ].filter((o): o is string => o != null),
  );
  if (!allowed.has(origin)) return null;
  for (const name of vendor.keys) {
    const value = envValue(name);
    if (value) return value;
  }
  return null;
}
