/** App settings: language, AI provider, imagery source, price provider. */
import { z } from "zod";
import { AiLogRetentionSchema } from "../ai-log";
import { LlmCapabilitiesSchema } from "../llm-capabilities";

export const LANGUAGES = ["en", "de", "fr"] as const;
export const LanguageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof LanguageSchema>;

// --- LLM --------------------------------------------------------------------

export const LlmProviderSchema = z.enum([
  "openai",
  "claude",
  "custom",
  "local",
]);
export type LlmProvider = z.infer<typeof LlmProviderSchema>;

export const LlmSettingsSchema = z.object({
  provider: LlmProviderSchema,
  model: z.string().max(200),
  baseUrl: z.string().max(2_000).optional(),
  /** Computed: a key is in the system's key store. Never stored. */
  hasApiKey: z.boolean().optional(),
});
export type LlmSettings = z.infer<typeof LlmSettingsSchema>;

// --- Settings ---------------------------------------------------------------

/**
 * The user's own statements about the custom tile source (`customTileUrl`).
 * The app cannot read them from a tile service, so they are stored as stated
 * and carried into the provenance of every count made on that source.
 */
export const CustomImagerySchema = z.object({
  /** Shown as the source in the legend, exports and provenance. */
  name: z.string().trim().min(1).max(80).optional(),
  /** Copyright line the source's licence asks for; shown on the map. */
  attribution: z.string().trim().min(1).max(200).optional(),
  /** Ground resolution in metres per pixel. */
  resolutionM: z.number().positive().max(100).optional(),
});
export type CustomImagery = z.infer<typeof CustomImagerySchema>;

export const SettingsSchema = z.object({
  /** At the first start the main process takes the system's language. */
  language: LanguageSchema.default("en"),
  llm: LlmSettingsSchema.optional(),
  /** What the map shows by default. */
  imageryProvider: z.enum(["esri", "custom"]).default("esri"),
  /** XYZ/WMS tile template with placeholders (provider "custom"). */
  customTileUrl: z.string().max(2_048).optional(),
  customImagery: CustomImagerySchema.optional(),
  /**
   * Own Overpass server (e.g. a local instance with a US extract). Asked
   * first; the public servers stay the fallback. Unset: public servers only.
   */
  overpassUrl: z.string().max(500).optional(),
  /** Computed: a key of the price provider is stored. Never stored itself. */
  hasPriceApiKey: z.boolean().optional(),
  /** First-run setup completed or skipped. */
  setupCompleted: z.boolean().optional(),
  /** The prompt to install the detection model is dismissed for good. */
  modelPromptDismissed: z.boolean().optional(),
  /** The getting-started list is hidden. */
  checklistDismissed: z.boolean().optional(),
  /**
   * Look for a new release on GitHub at start-up and once a day. Unset means
   * on; administrators who roll out versions themselves switch it off.
   */
  autoUpdateCheck: z.boolean().optional(),
  /**
   * Keep the AI record book (every request sent to an AI provider, stored
   * locally). Unset means on.
   */
  aiLogEnabled: z.boolean().optional(),
  /** How long the AI record book keeps entries; unset: the defaults. */
  aiLogRetention: AiLogRetentionSchema.optional(),
  /**
   * Context size of the configured AI model, from the last "Test
   * connection"; applies only while provider, model and address are
   * unchanged (`capabilitiesFor`).
   */
  llmCapabilities: LlmCapabilitiesSchema.optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

/**
 * A settings update names only the fields it changes. `partial()` alone
 * keeps the defaults, so an update without a language would reset the
 * stored one. Null removes an optional value. The computed key flags are
 * not writable.
 */
export const SettingsUpdateSchema = z
  .object({
    language: LanguageSchema,
    imageryProvider: SettingsSchema.shape.imageryProvider.unwrap(),
    llm: LlmSettingsSchema.omit({ hasApiKey: true }).nullable(),
    customTileUrl: SettingsSchema.shape.customTileUrl.unwrap().nullable(),
    customImagery: CustomImagerySchema.nullable(),
    overpassUrl: SettingsSchema.shape.overpassUrl.unwrap().nullable(),
    aiLogRetention: AiLogRetentionSchema.nullable(),
    setupCompleted: z.boolean(),
    modelPromptDismissed: z.boolean(),
    checklistDismissed: z.boolean(),
    autoUpdateCheck: z.boolean(),
    aiLogEnabled: z.boolean(),
  })
  .partial()
  .strict();
export type SettingsUpdate = z.infer<typeof SettingsUpdateSchema>;
