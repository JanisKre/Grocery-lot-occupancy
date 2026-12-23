import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const statement = { get: vi.fn(), run: vi.fn() };
  return {
    statement,
    db: { prepare: vi.fn(() => statement) },
    safeStorage: {
      decryptString: vi.fn(),
      encryptString: vi.fn(),
      isEncryptionAvailable: vi.fn(() => true),
      getSelectedStorageBackend: vi.fn((): string | undefined => undefined),
    },
  };
});

vi.mock("electron", () => ({
  app: { getLocale: () => "de-DE" },
  safeStorage: mocks.safeStorage,
}));
vi.mock("../../db/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../db/database")>()),
  getDb: () => mocks.db,
}));

import { setPolicyForTests } from "./policy.service";
import { getSettings } from "./settings.service";
import {
  KEYCHAIN_WEAK,
  deleteLlmApiKey,
  deletePriceApiKey,
  getLlmApiKey,
  getPriceApiKey,
  setLlmApiKey,
  priceProvider,
  setPriceApiKey,
  setSettings,
} from "./settings.service";

function settingsJson(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

/**
 * Backs the mocked statement with a key/value map, as the settings table
 * is, for tests that read and write several rows.
 */
function useStore(initial: Record<string, string>): Map<string, string> {
  const store = new Map(Object.entries(initial));
  mocks.db.prepare.mockImplementation(((sql: string) => ({
    get: (key: string) => {
      if (!store.has(key)) return undefined;
      return sql.startsWith("SELECT 1")
        ? { present: 1 }
        : { value: store.get(key) };
    },
    run: (key: string, value?: string) => {
      if (sql.startsWith("DELETE")) store.delete(key);
      else store.set(key, String(value));
    },
  })) as never);
  mocks.safeStorage.encryptString.mockImplementation((value: string) =>
    Buffer.from(value === "api-key" ? "secret" : value),
  );
  mocks.safeStorage.decryptString.mockImplementation((value: Buffer) =>
    value.toString() === "secret" ? "api-key" : value.toString(),
  );
  return store;
}

describe("settings persistence", () => {
  beforeEach(() => {
    mocks.db.prepare.mockImplementation(() => mocks.statement);
    mocks.statement.get.mockReset();
    mocks.statement.run.mockReset();
    mocks.safeStorage.decryptString.mockReset();
    mocks.safeStorage.encryptString.mockReset();
    mocks.safeStorage.isEncryptionAvailable.mockReturnValue(true);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("does not decrypt keychain values while loading startup settings", () => {
    useStore({
      "app.settings": JSON.stringify({
        language: "en",
        llm: { provider: "openai", model: "test-model" },
      }),
      "llm.apikey.openai": "enc",
      "llm.apikey.openai.origin": "https://api.openai.com",
      "prices.apikey.eodhd": "enc",
    });

    const settings = getSettings();

    expect(settings.llm?.hasApiKey).toBe(true);
    expect(settings.hasPriceApiKey).toBe(true);
    expect(mocks.safeStorage.decryptString).not.toHaveBeenCalled();
  });

  it("takes the system's language when nothing or damaged settings are stored", () => {
    mocks.statement.get.mockReturnValueOnce({ value: "not-json" });
    expect(getSettings()).toMatchObject({
      language: "de",
      imageryProvider: "esri",
    });
    expect(mocks.safeStorage.decryptString).not.toHaveBeenCalled();
  });

  it("loads settings saved with entries that no longer exist", () => {
    useStore({
      "app.settings": JSON.stringify({
        language: "fr",
        setupCompleted: true,
        checklistDismissed: true,
        modelPromptDismissed: true,
      }),
    });
    expect(getSettings()).toMatchObject({
      language: "fr",
      setupCompleted: true,
    });
    expect(getSettings()).not.toHaveProperty("checklistDismissed");
  });

  it("keeps what an update does not name, and null removes a value", () => {
    const store = useStore({
      "app.settings": settingsJson({
        language: "fr",
        setupCompleted: true,
        overpassUrl: "https://osm.example/api/interpreter",
      }),
    });
    expect(setSettings({ overpassUrl: null })).toMatchObject({
      language: "fr",
      setupCompleted: true,
    });
    const stored = JSON.parse(store.get("app.settings")!) as object;
    expect(stored).not.toHaveProperty("overpassUrl");
    // Whether a key exists is computed, never stored.
    expect(stored).not.toHaveProperty("hasPriceApiKey");
  });

  it("validates and normalizes a custom tile template before saving", () => {
    mocks.statement.get.mockReturnValue({ value: JSON.stringify({}) });

    expect(() =>
      setSettings({ customTileUrl: "http://insecure.example.com/{z}/{x}/{y}" }),
    ).toThrow(/not-https/);
    expect(() =>
      setSettings({ customTileUrl: "https://{s}.example.com/{z}/{x}/{y}" }),
    ).toThrow(/unknown-placeholder/);
    expect(mocks.statement.run).not.toHaveBeenCalled();

    expect(
      setSettings({ customTileUrl: " https://t.example.com/{z}/{x}/{y}.png " })
        .customTileUrl,
    ).toBe("https://t.example.com/{z}/{x}/{y}.png");
    mocks.statement.get.mockReset();
  });

  it("disconnects the custom tile source with an empty template", () => {
    mocks.statement.get.mockReturnValue({
      value: JSON.stringify({
        imageryProvider: "custom",
        customTileUrl: "https://t.example.com/{z}/{x}/{y}.png",
        customImagery: { name: "Own", resolutionM: 0.2 },
      }),
    });

    const next = setSettings({ customTileUrl: "" });
    expect(next.customTileUrl).toBeUndefined();
    expect(next.customImagery).toBeUndefined();
    const saved = JSON.parse(mocks.statement.run.mock.calls[0][1] as string);
    expect(saved).not.toHaveProperty("customTileUrl");
    expect(saved).not.toHaveProperty("customImagery");
    mocks.statement.get.mockReset();
  });

  it("rejects implausible statements about the custom tile source", () => {
    mocks.statement.get.mockReturnValue({ value: JSON.stringify({}) });

    expect(() => setSettings({ customImagery: { resolutionM: 0 } })).toThrow();
    expect(() =>
      setSettings({ customImagery: { name: "x".repeat(81) } }),
    ).toThrow();
    expect(
      setSettings({ customImagery: { name: " Ortho ", resolutionM: 0.2 } })
        .customImagery,
    ).toEqual({ name: "Ortho", resolutionM: 0.2 });
    mocks.statement.get.mockReset();
  });

  it("reports key presence for the newly selected provider", () => {
    for (const name of [
      "LLM_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
    ])
      vi.stubEnv(name, "");
    useStore({
      "app.settings": settingsJson({
        llm: { provider: "openai", model: "gpt-4.1-mini" },
      }),
      "llm.apikey.openai": "enc",
      "llm.apikey.openai.origin": "https://api.openai.com",
    });
    expect(getSettings().llm?.hasApiKey).toBe(true);
    const next = setSettings({
      llm: { provider: "claude", model: "claude-sonnet-4-6" },
    });
    expect(next.llm?.hasApiKey).toBe(false);
  });

  it("encrypts and decrypts LLM keys only on explicit use", () => {
    const store = useStore({ "app.settings": settingsJson({}) });
    setLlmApiKey("openai", "api-key");
    expect(mocks.safeStorage.encryptString).toHaveBeenCalledWith("api-key");
    expect(store.get("llm.apikey.openai.origin")).toBe(
      "https://api.openai.com",
    );
    expect(mocks.safeStorage.decryptString).not.toHaveBeenCalled();
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBe("api-key");
  });

  it("removes a stored LLM key and its bound origin", () => {
    const store = useStore({ "app.settings": settingsJson({}) });
    setLlmApiKey("openai", "api-key");
    expect(store.has("llm.apikey.openai")).toBe(true);
    deleteLlmApiKey("openai");
    expect(store.has("llm.apikey.openai")).toBe(false);
    expect(store.has("llm.apikey.openai.origin")).toBe(false);
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBeNull();
  });

  it("falls back to environment keys when the stored key cannot be decrypted", () => {
    vi.stubEnv("OPENAI_API_KEY", "env-key");
    useStore({
      "app.settings": settingsJson({}),
      "llm.apikey.openai": "invalid-base64",
      "llm.apikey.openai.origin": "https://api.openai.com",
    });
    mocks.safeStorage.decryptString.mockImplementation(() => {
      throw new Error("keychain unavailable");
    });

    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBe("env-key");
  });

  it("never sends a stored key to a base URL it was not saved for", () => {
    const store = useStore({
      "app.settings": settingsJson({
        llm: {
          provider: "claude",
          model: "m",
          baseUrl: "https://proxy.example/anthropic",
        },
      }),
    });
    setLlmApiKey("claude", "claude-key");
    expect(store.get("llm.apikey.claude.origin")).toBe("https://proxy.example");
    expect(getLlmApiKey("claude", "https://proxy.example/anthropic")).toBe(
      "claude-key",
    );
    // The base URL is changed afterwards (by the user or a compromised window).
    store.set(
      "app.settings",
      settingsJson({
        llm: {
          provider: "claude",
          model: "m",
          baseUrl: "https://attacker.example",
        },
      }),
    );
    expect(getLlmApiKey("claude", "https://attacker.example")).toBeNull();
    expect(getSettings().llm?.hasApiKey).toBe(false);
  });

  it("sends vendor keys from the environment only to the vendor (or its base URL variable)", () => {
    useStore({ "app.settings": settingsJson({}) });
    vi.stubEnv("ANTHROPIC_API_KEY", "ant-env");
    vi.stubEnv("LLM_API_KEY", "");
    expect(getLlmApiKey("claude", "https://api.anthropic.com")).toBe("ant-env");
    expect(getLlmApiKey("claude", "https://proxy.example")).toBeNull();
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://proxy.example/anthropic");
    expect(getLlmApiKey("claude", "https://proxy.example")).toBe("ant-env");
    expect(getLlmApiKey("custom", "https://proxy.example")).toBeNull();
    // The generic variable: a proxy on this computer, or the address in
    // LLM_BASE_URL, never a base URL changed in the settings.
    vi.stubEnv("LLM_API_KEY", "generic");
    expect(getLlmApiKey("custom", "http://localhost:6655/v1")).toBe("generic");
    expect(getLlmApiKey("custom", "https://proxy.example")).toBeNull();
    vi.stubEnv("LLM_BASE_URL", "https://proxy.example/v1");
    expect(getLlmApiKey("custom", "https://proxy.example")).toBe("generic");
    expect(getLlmApiKey("custom", "http://localhost:6655/v1")).toBeNull();
    expect(getLlmApiKey("local", "http://localhost:11434/v1")).toBeNull();
  });

  it("refuses an AI base URL in clear text to another computer", () => {
    useStore({ "app.settings": settingsJson({}) });
    expect(() =>
      setSettings({
        llm: {
          provider: "custom",
          model: "m",
          baseUrl: "http://10.0.0.5:8080/v1",
        },
      }),
    ).toThrow(/HTTPS required/);
    expect(
      setSettings({
        llm: {
          provider: "custom",
          model: "m",
          baseUrl: "http://localhost:8080/v1",
        },
      }).llm?.baseUrl,
    ).toBe("http://localhost:8080/v1");
  });

  it("refuses to store user keys behind Linux's fixed-password fallback", () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      const store = useStore({ "app.settings": settingsJson({}) });
      mocks.safeStorage.getSelectedStorageBackend.mockReturnValue("basic_text");
      expect(() => setLlmApiKey("openai", "k")).toThrow(KEYCHAIN_WEAK);
      expect(() => setPriceApiKey("eodhd", "k")).toThrow(KEYCHAIN_WEAK);
      expect(store.has("llm.apikey.openai")).toBe(false);
      mocks.safeStorage.getSelectedStorageBackend.mockReturnValue(
        "gnome_libsecret",
      );
      setLlmApiKey("openai", "k");
      expect(store.has("llm.apikey.openai")).toBe(true);
    } finally {
      Object.defineProperty(process, "platform", platform);
      mocks.safeStorage.getSelectedStorageBackend.mockReturnValue(undefined);
    }
  });

  it("keeps the price provider's key encrypted and removes it", () => {
    const store = useStore({});
    setPriceApiKey("eodhd", " api-key ");
    expect(store.get("prices.apikey.eodhd")).not.toContain("api-key");
    expect(getPriceApiKey("eodhd")).toBe("api-key");
    // One provider at a time.
    setPriceApiKey("twelvedata", "other-key");
    expect(priceProvider()).toBe("twelvedata");
    expect(getPriceApiKey("eodhd")).toBeNull();
    deletePriceApiKey();
    expect(priceProvider()).toBeNull();
    expect(getSettings().hasPriceApiKey).toBe(false);
  });
});

describe("environment keys under the machine-wide policy", () => {
  afterEach(() => {
    setPolicyForTests(null);
    vi.unstubAllEnvs();
  });

  it("ignores every environment key when the policy forbids them", () => {
    useStore({});
    vi.stubEnv("OPENAI_API_KEY", "o-env");
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBe("o-env");
    setPolicyForTests({ environmentKeys: false });
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBeNull();
  });
});
