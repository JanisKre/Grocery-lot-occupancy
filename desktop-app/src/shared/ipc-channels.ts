/**
 * Central IPC channel names as constants — no magic strings.
 * Naming convention: 'domain:action'. Every invoke channel has a request and
 * a response schema in ipc-schema.ts and a method in the preload; the push
 * and streaming channels are listed at the end.
 */
export const IPC = {
  // Watchlists and their stores (SQLite). The main process owns them; the
  // window sends changes, never a whole watchlist.
  listWatchlists: "watchlists:list",
  loadWatchlist: "watchlists:load",
  createWatchlist: "watchlists:create",
  createExampleWatchlist: "watchlists:createExample",
  renameWatchlist: "watchlists:rename",
  deleteWatchlist: "watchlists:delete",
  exportWatchlistFile: "watchlists:exportFile",
  importWatchlistFile: "watchlists:importFile",
  addStores: "stores:add",
  updateStore: "stores:update",
  removeStores: "stores:remove",

  // Finding stores: the bundled list, a file, an address
  catalogue: "catalogue:chains",
  sampleCatalogue: "catalogue:sample",
  parseCsv: "csv:parse",
  parseXlsx: "xlsx:parse",
  geocode: "geocode:search",
  placesAutocomplete: "places:autocomplete",

  // Parking areas OpenStreetMap knows around a store
  lotCandidates: "lots:candidates",
  // Building footprints of the roof mask around a store
  buildingOverlay: "buildings:overlay",

  // Batch jobs over a watchlist: read outlines, count images
  startJob: "jobs:start",
  cancelJob: "jobs:cancel",
  listJobs: "jobs:list",

  // Image series of one store
  scanSeries: "series:scan",
  cancelScan: "series:cancel",
  getSeries: "series:get",
  sceneBoxes: "series:boxes",
  reviewScene: "series:review",
  // What an AI model that takes images says about one image
  sceneOpinion: "series:opinion",
  // Hand counts of all stores beside the detector's
  countingAccuracy: "series:accuracy",

  // Fill per store, and fill against share prices
  storeOccupancy: "occupancy:stores",
  analysisOverview: "analysis:overview",
  analysisChain: "analysis:chain",
  analysisQuarter: "analysis:quarter",
  pickAnnouncement: "announcements:pick",
  studyStatus: "study:status",
  openHeldOut: "study:openHeldOut",

  // Share prices: imported files, or one provider with the user's key
  priceStatus: "prices:status",
  previewPriceFile: "prices:preview",
  importPriceFile: "prices:import",
  fetchPrices: "prices:fetch",
  confirmPriceJump: "prices:confirmJump",
  removePrices: "prices:remove",
  setPriceApiKey: "prices:setKey", // -> safeStorage
  deletePriceApiKey: "prices:deleteKey",
  testPriceApiKey: "prices:testKey",

  // What the chains reported (one CSV file), and fill against each of it
  outcomeStatus: "outcomes:status",
  previewOutcomeFile: "outcomes:preview",
  importOutcomeFile: "outcomes:import",
  removeOutcomes: "outcomes:remove",
  // Figures an AI model proposes from a pasted earnings release
  proposeOutcomes: "outcomes:propose",
  outcomeLinks: "outcomes:links",

  // What leaves the app
  exportTable: "export:table",
  // Counts and manifest for research/measurement, as one ZIP file
  exportReplication: "export:replication",
  // Methods and results of the watchlist as a Markdown draft
  exportReport: "export:report",
  captureView: "view:capture",
  // Reveal a file this run exported in the file manager
  showExportedFile: "file:showExported",
  // Plain text to the clipboard. The renderer's navigator.clipboard is
  // blocked because every permission request is denied.
  clipboardWriteText: "clipboard:writeText",

  // Images on the map
  imagerySelect: "imagery:select",
  imageryTimeline: "imagery:timeline",
  imageryWaybackImage: "imagery:waybackImage",
  imageryTestCustom: "imagery:testCustom",

  // Vehicle detection model
  modelStatus: "model:status",

  // Conversations with the assistant (SQLite)
  listConversations: "conversations:list",
  loadConversation: "conversations:load",
  saveConversation: "conversations:save",
  deleteConversation: "conversations:delete",

  // AI provider setup
  llmTestConnection: "llm:testConnection",
  llmListModels: "llm:listModels",
  llmDetectLocal: "llm:detectLocal",
  hfSearchModels: "hf:searchModels",
  hfModelFiles: "hf:modelFiles",

  // AI record book: every request sent to an AI provider (local only)
  aiLogList: "aiLog:list",
  aiLogGet: "aiLog:get",
  aiLogClear: "aiLog:clear",
  aiLogExport: "aiLog:export",

  // Settings
  getSettings: "settings:get",
  setSettings: "settings:set",
  setLlmApiKey: "settings:setLlmApiKey", // -> safeStorage
  deleteLlmApiKey: "settings:deleteLlmApiKey",

  // App updates (GitHub releases)
  updateStatus: "update:status",
  updateCheck: "update:check",
  updateDownload: "update:download", // Windows only: download in the background
  updateInstall: "update:install", // Windows only: restart into the installer

  // Support and data
  diagnosticsExport: "diagnostics:export",
  dataResetAll: "data:resetAll",
  policyGet: "policy:get",
  backupCreate: "backup:create",
  backupRestore: "backup:restore",
  geocodingCacheClear: "geocoding:clearCache",

  // The user's answer to a proxy credential prompt; nothing is stored.
  proxyAuthAnswer: "proxy:authAnswer",
} as const;

/** Messages the main process sends to the window on its own. */
export const IPC_PUSH = {
  jobEvent: "jobs:event",
  scanProgress: "series:progress",
  updateChanged: "update:changed",
  proxyAuthRequest: "proxy:authRequest",
  // A watchlist file opened from the file manager was imported, or not
  watchlistOpened: "watchlists:opened",
} as const;

/**
 * Streams: the window sends `<channel>` with a random stream id and gets
 * chunks on `<channel>:<stream id>`; `<channel>:cancel` stops it.
 */
export const IPC_STREAM = {
  llm: "llm:stream",
  modelDownload: "model:download",
  ollamaPull: "ollama:pull",
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
