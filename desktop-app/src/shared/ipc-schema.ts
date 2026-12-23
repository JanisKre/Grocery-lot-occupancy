import {
  OutcomeProposalRequestSchema,
  OutcomeProposalsSchema,
} from "./outcome-proposals";
import { SceneOpinionSchema } from "./scene-quality";
import { z } from "zod";
import { AiLogDetailSchema, AiLogPageSchema } from "./ai-log";
import {
  BuildingOverlayRequestSchema,
  BuildingOverlaySchema,
} from "./building-overlay";
import {
  ImageSeriesSchema,
  ScanProgressSchema,
  SceneBoxesSchema,
  SceneKeySchema,
  SceneReviewSchema,
} from "./image-series";
import {
  ImageryCandidateSchema,
  ImagerySelectionSchema,
  ImageryViewRequestSchema,
} from "./imagery-sources";
import { ImageryTimelineSchema, PinnedWaybackSchema } from "./imagery-wayback";
import { ColumnOverridesSchema } from "./import-fields";
import { ValidationSampleSchema } from "./count-validation";
import type { IpcChannel } from "./ipc-channels";
import { LotCandidatesSchema } from "./ipc-schema/lots";
import { PlaceSuggestionSchema } from "./ipc-schema/places";
import {
  HfModelFilesSchema,
  HfModelSortSchema,
  HfModelSummarySchema,
  ImagerySourceTestSchema,
  LlmConnectionTestSchema,
  LocalRuntimeStatusSchema,
  PriceKeyTestSchema,
  UpdateStatusSchema,
} from "./ipc-schema/provider-setup";
import {
  ApiKeySchema,
  CLIPBOARD_TEXT_MAX_CHARS,
  IMPORT_BASE64_MAX_CHARS,
  IMPORT_TEXT_MAX_CHARS,
  OkSchema,
  PointSchema,
  SavedPathSchema,
  StoreRefSchema,
} from "./ipc-schema/request-parts";
import { HF_REPO_ID_PATTERN } from "./llm-config";
import { PolicyStatusSchema } from "./policy";
import { ProxyAuthAnswerSchema } from "./proxy-auth";
import {
  AnalysisOverviewSchema,
  AnalysisQuerySchema,
  CaptureRequestSchema,
  CatalogueSampleRequestSchema,
  CatalogueSampleSchema,
  CatalogueSchema,
  ChainAnalysisSchema,
  ConversationSchema,
  ConversationSummarySchema,
  ExportTableRequestSchema,
  ReplicationRequestSchema,
  ReportRequestSchema,
  ReportResultSchema,
  ReplicationResultSchema,
  ExportTableResultSchema,
  IdSchema,
  ImportResultSchema,
  MERGED_STORES_MAX,
  MergedStoreSchema,
  IsoDaySchema,
  JobSchema,
  JobStartSchema,
  LanguageSchema,
  LlmProviderSchema,
  OUTCOME_FILE_MAX_CHARS,
  OutcomeLinksRequestSchema,
  OutcomeLinksSchema,
  OutcomePreviewSchema,
  OutcomeSeriesInfoSchema,
  PRICE_FILE_MAX_CHARS,
  PriceColumnsSchema,
  PricePreviewSchema,
  PriceProviderSchema,
  PriceRoleSchema,
  PriceSeriesInfoSchema,
  QuarterAnalysisSchema,
  SettingsSchema,
  SettingsUpdateSchema,
  StoreInputSchema,
  StoreOccupancySchema,
  StorePatchSchema,
  StoreSchema,
  StoreSourceSchema,
  StudyStatusSchema,
  TickerSchema,
  WATCHLIST_MAX_STORES,
  WatchlistNameSchema,
  WatchlistSchema,
  WatchlistSummarySchema,
} from "./types";

// Schemas that are not channel maps live in `./ipc-schema/`, one module per
// topic; they are re-exported here so imports from "…/ipc-schema" work.
export * from "./ipc-schema/lots";
export * from "./ipc-schema/places";
export * from "./ipc-schema/provider-setup";
export * from "./ipc-schema/request-parts";
export * from "./ipc-schema/streams";

const WatchlistIdSchema = z.object({ watchlistId: IdSchema });
const StoreIdsSchema = z.array(IdSchema).min(1).max(WATCHLIST_MAX_STORES);
/** Real stores only: the synthetic example's never enter a watchlist. */
const StoreInputsSchema = z
  .array(
    StoreInputSchema.extend({
      source: StoreSourceSchema.exclude(["synthetic"]),
    }),
  )
  .max(WATCHLIST_MAX_STORES);

/** A watchlist file the file manager opened: the new watchlist, or why not. */
export const WatchlistOpenedSchema = z.object({
  fileName: z.string(),
  watchlist: WatchlistSchema.nullable(),
  /** Starts with an error code, like the error of a refused call. */
  error: z.string().nullable(),
});
export type WatchlistOpened = z.infer<typeof WatchlistOpenedSchema>;

const PriceFileSchema = z.object({
  content: z.string().max(PRICE_FILE_MAX_CHARS),
  fileName: z.string().max(300),
  /** Null: the app guesses the columns. */
  columns: PriceColumnsSchema.nullable(),
});

const PriceStatusSchema = z.object({
  /** Stored series without their prices. */
  series: z.array(PriceSeriesInfoSchema).max(1_000),
  /** The provider whose key is stored; there is one at a time. */
  provider: PriceProviderSchema.nullable(),
  /** False: the administrator switched the provider off. */
  providerAllowed: z.boolean(),
});

/**
 * Request schemas per IPC channel. Requests are validated in the main
 * process with .parse(), before any handler code runs.
 */
export const ipcRequest = {
  // --- Watchlists ---
  "watchlists:list": z.void(),
  "watchlists:load": WatchlistIdSchema,
  "watchlists:create": z.object({
    name: WatchlistNameSchema,
    /** Repeated stores are added once. */
    stores: StoreInputsSchema,
  }),
  /** Opens the synthetic example; there is only one. */
  "watchlists:createExample": z.void(),
  "watchlists:rename": z.object({
    watchlistId: IdSchema,
    name: WatchlistNameSchema,
  }),
  /** Also deletes the stores' image series. */
  "watchlists:delete": WatchlistIdSchema,
  "watchlists:exportFile": z.object({
    watchlistId: IdSchema,
    locale: LanguageSchema,
  }),
  "watchlists:importFile": z.object({ locale: LanguageSchema }),
  "stores:add": z.object({
    watchlistId: IdSchema,
    stores: StoreInputsSchema.min(1),
  }),
  "stores:update": z.object({
    watchlistId: IdSchema,
    storeId: IdSchema,
    patch: StorePatchSchema,
  }),
  "stores:remove": z.object({
    watchlistId: IdSchema,
    storeIds: StoreIdsSchema,
  }),

  // --- Finding stores ---
  "catalogue:chains": z.void(),
  "catalogue:sample": CatalogueSampleRequestSchema,
  "csv:parse": z.object({
    // Bounded: the file is parsed in the main process, and tens of
    // megabytes of rows blocked it for half a minute.
    content: z.string().max(IMPORT_TEXT_MAX_CHARS),
    /** Columns assigned by hand in the import dialog. */
    overrides: ColumnOverridesSchema.optional(),
  }),
  "xlsx:parse": z.object({
    base64: z.string().max(IMPORT_BASE64_MAX_CHARS),
    overrides: ColumnOverridesSchema.optional(),
  }),
  "geocode:search": z.object({ query: z.string().trim().min(1).max(500) }),
  "places:autocomplete": z.object({
    query: z.string().trim().min(1).max(200),
    /** Map view the results are biased towards. */
    near: PointSchema.extend({
      zoom: z.number().min(0).max(22).optional(),
    }).optional(),
  }),

  // --- Lots, jobs and images ---
  "lots:candidates": StoreRefSchema,
  "buildings:overlay": BuildingOverlayRequestSchema,
  "jobs:start": JobStartSchema,
  "jobs:cancel": z.object({ jobId: z.string().uuid() }),
  "jobs:list": z.void(),
  "series:scan": StoreRefSchema.extend({
    /** Only these images (a retry, "count this image"); default: all due. */
    keys: z.array(SceneKeySchema).min(1).max(300).optional(),
    /** Images to add first (the one the map shows), so no lookup is needed. */
    images: z.array(ImageryCandidateSchema).min(1).max(10).optional(),
  }),
  "series:cancel": StoreRefSchema,
  "series:get": StoreRefSchema,
  "series:boxes": StoreRefSchema.extend({ key: SceneKeySchema }),
  "series:review": StoreRefSchema.extend({
    key: SceneKeySchema,
    /** Null removes the review. */
    review: SceneReviewSchema.omit({ reviewedAt: true }).nullable(),
  }),
  "series:opinion": StoreRefSchema.extend({ key: SceneKeySchema }),
  "series:accuracy": WatchlistIdSchema,

  // --- Fill and share prices ---
  "occupancy:stores": WatchlistIdSchema,
  "analysis:overview": AnalysisQuerySchema,
  "analysis:chain": AnalysisQuerySchema.extend({ ticker: TickerSchema }),
  "analysis:quarter": AnalysisQuerySchema.extend({
    ticker: TickerSchema,
    periodEnd: IsoDaySchema,
  }),
  "announcements:pick": z.object({
    ticker: TickerSchema,
    periodEnd: IsoDaySchema,
    /** Null takes the choice back. */
    accession: z.string().min(1).max(40).nullable(),
  }),
  "study:status": z.void(),
  // An explicit literal: this is recorded and cannot be undone.
  "study:openHeldOut": z.object({
    tickers: z.array(TickerSchema).min(1).max(1_000),
    confirm: z.literal("open-held-out-period"),
  }),
  "prices:status": z.void(),
  "prices:preview": PriceFileSchema,
  "prices:import": PriceFileSchema.extend({
    symbol: TickerSchema,
    role: PriceRoleSchema,
    columns: PriceColumnsSchema,
    /**
     * What the user says about a file with one close column: adjusted for
     * splits and dividends or not. A file with an adjusted column is.
     */
    adjusted: z.boolean(),
  }),
  "prices:fetch": z.object({ symbol: TickerSchema, role: PriceRoleSchema }),
  /** `day` is one of the series' `jumps`; false takes a confirmation back. */
  "prices:confirmJump": z.object({
    symbol: TickerSchema,
    role: PriceRoleSchema,
    day: IsoDaySchema,
    confirmed: z.boolean(),
  }),
  "prices:remove": z.object({ symbol: TickerSchema, role: PriceRoleSchema }),
  /** Replaces the key of the other provider. */
  "prices:setKey": z.object({
    provider: PriceProviderSchema,
    apiKey: ApiKeySchema,
  }),
  "prices:deleteKey": z.void(),
  "prices:testKey": z.void(),

  "outcomes:status": z.void(),
  "outcomes:preview": z.object({
    content: z.string().max(OUTCOME_FILE_MAX_CHARS),
  }),
  "outcomes:import": z.object({
    content: z.string().max(OUTCOME_FILE_MAX_CHARS),
    fileName: z.string().max(300),
  }),
  /** Null: of every chain. */
  "outcomes:remove": z.object({ ticker: TickerSchema.nullable() }),
  "outcomes:propose": OutcomeProposalRequestSchema,
  "outcomes:links": OutcomeLinksRequestSchema,

  // --- What leaves the app ---
  "export:table": ExportTableRequestSchema,
  "export:replication": ReplicationRequestSchema,
  "export:report": ReportRequestSchema,
  "view:capture": CaptureRequestSchema,
  /** Only paths the main process remembered from a save dialog are shown. */
  "file:showExported": z.object({ path: z.string().min(1).max(4096) }),
  "clipboard:writeText": z.object({
    /** Plain text only, bounded: no HTML, images or file references. */
    text: z.string().min(1).max(CLIPBOARD_TEXT_MAX_CHARS),
  }),

  // --- Images on the map ---
  "imagery:select": ImageryViewRequestSchema,
  "imagery:timeline": ImageryViewRequestSchema.extend({
    /** Return the versions at once; capture dates may follow (pendingIds). */
    quick: z.boolean().optional(),
    /**
     * Every image of a lot, at the detection zoom and one below (where
     * Esri's satellite scenes often end), by capture date.
     */
    lot: z.boolean().optional(),
  }),
  "imagery:waybackImage": ImageryViewRequestSchema.extend({
    version: PinnedWaybackSchema,
  }),
  /** Where to request the sample tile; a fixed point when omitted. */
  "imagery:testCustom": z.object({ point: PointSchema.optional() }),
  "model:status": z.void(),

  // --- Assistant ---
  "conversations:list": z.void(),
  "conversations:load": z.object({ id: IdSchema }),
  "conversations:save": z.object({ conversation: ConversationSchema }),
  "conversations:delete": z.object({ id: IdSchema }),
  "llm:testConnection": z.void(),
  "llm:listModels": z.void(),
  "llm:detectLocal": z.void(),
  "hf:searchModels": z.object({
    query: z.string().trim().max(100),
    sort: HfModelSortSchema,
  }),
  "hf:modelFiles": z.object({ repoId: z.string().regex(HF_REPO_ID_PATTERN) }),
  "aiLog:list": z.object({ offset: z.number().int().min(0).max(100_000) }),
  "aiLog:get": z.object({ id: z.number().int().nonnegative() }),
  // An explicit literal, like the data reset: the record book is evidence.
  "aiLog:clear": z.object({ confirm: z.literal("clear-ai-log") }),
  "aiLog:export": z.object({ format: z.enum(["json", "csv"]) }),

  // --- Settings, updates, data ---
  "settings:get": z.void(),
  "settings:set": z.object({ settings: SettingsUpdateSchema }),
  "settings:setLlmApiKey": z.object({
    provider: LlmProviderSchema,
    apiKey: ApiKeySchema,
  }),
  "settings:deleteLlmApiKey": z.object({ provider: LlmProviderSchema }),
  "update:status": z.void(),
  "update:check": z.void(),
  "update:download": z.void(),
  "update:install": z.void(),
  "diagnostics:export": z.void(),
  // An explicit literal, so no malformed or replayed call can wipe the data.
  "data:resetAll": z.object({ confirm: z.literal("delete-all-data") }),
  "policy:get": z.void(),
  "backup:create": z.void(),
  // An explicit literal, like the data reset: a restore replaces all data.
  "backup:restore": z.object({ confirm: z.literal("restore-backup") }),
  "geocoding:clearCache": z.void(),
  // The user's answer to a proxy credential prompt (null: cancelled).
  "proxy:authAnswer": ProxyAuthAnswerSchema,
} as const satisfies Record<IpcChannel, z.ZodType>;

/** Response schemas per IPC channel. */
export const ipcResponse = {
  /** Last changed first. */
  "watchlists:list": z.array(WatchlistSummarySchema),
  "watchlists:load": WatchlistSchema.nullable(),
  "watchlists:create": WatchlistSchema,
  "watchlists:createExample": WatchlistSchema,
  "watchlists:rename": WatchlistSummarySchema,
  "watchlists:delete": z.void(),
  "watchlists:exportFile": SavedPathSchema,
  /** Null: the user cancelled the dialog. */
  "watchlists:importFile": WatchlistSchema.nullable(),
  "stores:add": z.object({
    added: z.array(StoreSchema),
    /** Stores left out because the watchlist already has them. */
    duplicates: z.number().int().nonnegative(),
    /** Which ones, and the store each repeats (the first 100). */
    merged: z.array(MergedStoreSchema).max(MERGED_STORES_MAX),
  }),
  "stores:update": StoreSchema,
  "stores:remove": z.void(),

  "catalogue:chains": CatalogueSchema,
  "catalogue:sample": CatalogueSampleSchema,
  "csv:parse": ImportResultSchema,
  "xlsx:parse": ImportResultSchema,
  "geocode:search": z.array(PlaceSuggestionSchema).max(50),
  "places:autocomplete": z.object({
    suggestions: z.array(PlaceSuggestionSchema).max(50),
    /** The search service did not answer. */
    unavailable: z.boolean(),
    /** It was not asked: the proxy sign-in is missing or was cancelled. */
    proxySignInMissing: z.boolean(),
  }),

  "lots:candidates": LotCandidatesSchema,
  "buildings:overlay": BuildingOverlaySchema,
  "jobs:start": JobSchema,
  "jobs:cancel": z.void(),
  /** Running jobs and those that ended in this run of the app. */
  "jobs:list": z.array(JobSchema),
  "series:scan": ScanProgressSchema,
  "series:cancel": z.void(),
  "series:get": ImageSeriesSchema,
  /** Null: the image is not counted, or the example has no boxes. */
  "series:boxes": SceneBoxesSchema.nullable(),
  "series:review": z.void(),
  "series:opinion": SceneOpinionSchema,
  "series:accuracy": z.array(ValidationSampleSchema),

  "occupancy:stores": z.array(StoreOccupancySchema),
  "analysis:overview": AnalysisOverviewSchema,
  "analysis:chain": ChainAnalysisSchema.nullable(),
  "analysis:quarter": QuarterAnalysisSchema.nullable(),
  "announcements:pick": z.void(),
  "study:status": StudyStatusSchema,
  "study:openHeldOut": StudyStatusSchema,
  "prices:status": PriceStatusSchema,
  "prices:preview": PricePreviewSchema,
  "prices:import": PriceSeriesInfoSchema,
  "prices:fetch": PriceSeriesInfoSchema,
  "prices:confirmJump": PriceSeriesInfoSchema,
  "prices:remove": z.void(),
  "prices:setKey": z.void(),
  "prices:deleteKey": z.void(),
  "prices:testKey": PriceKeyTestSchema,
  "outcomes:status": z.array(OutcomeSeriesInfoSchema).max(10_000),
  "outcomes:preview": OutcomePreviewSchema,
  "outcomes:import": z.array(OutcomeSeriesInfoSchema).max(10_000),
  "outcomes:remove": z.void(),
  "outcomes:propose": OutcomeProposalsSchema,
  "outcomes:links": OutcomeLinksSchema.nullable(),

  "export:table": ExportTableResultSchema,
  "export:replication": ReplicationResultSchema,
  "export:report": ReportResultSchema,
  /** `path` is null for the clipboard; `ok` is false when cancelled. */
  "view:capture": z.object({ ok: z.boolean(), path: z.string().nullable() }),
  "file:showExported": OkSchema,
  "clipboard:writeText": OkSchema,

  "imagery:select": ImagerySelectionSchema,
  "imagery:timeline": ImageryTimelineSchema,
  "imagery:waybackImage": ImageryCandidateSchema.nullable(),
  "imagery:testCustom": ImagerySourceTestSchema,
  "model:status": z.object({
    available: z.boolean(),
    /** Name and version of the installed detector; null without one. */
    name: z.string().nullable(),
    /** False: another model than the app's own release. */
    isReleaseModel: z.boolean(),
    /** Folder where the app expects the model. */
    installDir: z.string(),
    /** A download source is configured (otherwise manual instructions only). */
    downloadConfigured: z.boolean(),
  }),

  "conversations:list": z.array(ConversationSummarySchema),
  "conversations:load": ConversationSchema.nullable(),
  "conversations:save": OkSchema,
  "conversations:delete": OkSchema,
  "llm:testConnection": LlmConnectionTestSchema,
  "llm:listModels": z.object({
    models: z.array(z.object({ id: z.string(), label: z.string().optional() })),
  }),
  "llm:detectLocal": z.array(LocalRuntimeStatusSchema),
  "hf:searchModels": z.array(HfModelSummarySchema),
  "hf:modelFiles": HfModelFilesSchema,
  "aiLog:list": AiLogPageSchema,
  "aiLog:get": AiLogDetailSchema.nullable(),
  "aiLog:clear": OkSchema,
  "aiLog:export": SavedPathSchema,

  "settings:get": SettingsSchema,
  "settings:set": SettingsSchema,
  "settings:setLlmApiKey": OkSchema,
  "settings:deleteLlmApiKey": OkSchema,
  "update:status": UpdateStatusSchema,
  "update:check": UpdateStatusSchema,
  "update:download": UpdateStatusSchema,
  "update:install": OkSchema,
  "diagnostics:export": SavedPathSchema,
  "data:resetAll": OkSchema,
  "policy:get": PolicyStatusSchema,
  "backup:create": SavedPathSchema,
  "backup:restore": z.discriminatedUnion("state", [
    z.object({ state: z.literal("cancelled") }),
    z.object({ state: z.literal("restarting") }),
    z.object({
      state: z.literal("rejected"),
      problem: z.enum([
        "not-a-database",
        "not-this-app",
        "newer-schema",
        "damaged",
      ]),
      schemaVersion: z.number().int().optional(),
    }),
  ]),
  "geocoding:clearCache": z.object({ removed: z.number().int().min(0) }),
  "proxy:authAnswer": OkSchema,
} as const satisfies Record<IpcChannel, z.ZodType>;

export type IpcRequest = {
  [K in keyof typeof ipcRequest]: z.infer<(typeof ipcRequest)[K]>;
};
export type IpcResponse = {
  [K in keyof typeof ipcResponse]: z.infer<(typeof ipcResponse)[K]>;
};
