import { contextBridge, ipcRenderer } from "electron";
import type { ScanProgress } from "@shared/image-series";
import { IPC, IPC_PUSH, IPC_STREAM } from "@shared/ipc-channels";
import type {
  IpcRequest,
  IpcResponse,
  LlmStreamChunk,
  LlmStreamRequest,
  ModelDownloadChunk,
  OllamaPullChunk,
  UpdateStatus,
  WatchlistOpened,
} from "@shared/ipc-schema";
import type { ProxyAuthPush } from "@shared/proxy-auth";
import type { JobEvent } from "@shared/types";

/** The method of a channel without a request. */
function ask<K extends keyof IpcRequest>(channel: K) {
  return (): Promise<IpcResponse[K]> => ipcRenderer.invoke(channel);
}

/** The method of a channel that takes its request object as it is. */
function call<K extends keyof IpcRequest>(channel: K) {
  return (request: IpcRequest[K]): Promise<IpcResponse[K]> =>
    ipcRenderer.invoke(channel, request);
}

/** Subscribes to a message main sends on its own; returns the unsubscribe. */
function on<T>(channel: string) {
  return (listener: (message: T) => void): (() => void) => {
    const handler = (_event: unknown, message: T): void => listener(message);
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.removeListener(channel, handler);
    };
  };
}

/** Like `on`, but keeps what arrives before the window listens. */
function onceListening<T>(channel: string) {
  const early: T[] = [];
  const listeners = new Set<(message: T) => void>();
  on<T>(channel)((message) => {
    if (listeners.size === 0) early.push(message);
    for (const listener of listeners) listener(message);
  });
  return (listener: (message: T) => void): (() => void) => {
    listeners.add(listener);
    for (const message of early.splice(0)) listener(message);
    return () => {
      listeners.delete(listener);
    };
  };
}

/**
 * Starts a stream: main answers with chunks on a channel of its own. The
 * returned function cancels it and stops listening.
 */
function stream<T>(
  channel: string,
  request: Record<string, unknown>,
  onChunk: (chunk: T) => void,
): () => void {
  const streamId = globalThis.crypto.randomUUID();
  const stopListening = on<T>(`${channel}:${streamId}`)(onChunk);
  ipcRenderer.send(channel, { streamId, ...request });
  return () => {
    stopListening();
    ipcRenderer.send(`${channel}:cancel`, { streamId });
  };
}

/**
 * The typed, whitelisted API of the renderer (`window.api`). The renderer
 * gets no direct ipcRenderer access — only these methods.
 */
const api = {
  // --- Watchlists and stores ------------------------------------------------
  listWatchlists: ask(IPC.listWatchlists),
  loadWatchlist: call(IPC.loadWatchlist),
  createWatchlist: call(IPC.createWatchlist),
  /** Creates or opens the synthetic example. */
  createExampleWatchlist: ask(IPC.createExampleWatchlist),
  renameWatchlist: call(IPC.renameWatchlist),
  deleteWatchlist: call(IPC.deleteWatchlist),
  exportWatchlistFile: call(IPC.exportWatchlistFile),
  importWatchlistFile: call(IPC.importWatchlistFile),
  /** A watchlist file was opened from the file manager. */
  onWatchlistOpened: onceListening<WatchlistOpened>(IPC_PUSH.watchlistOpened),
  addStores: call(IPC.addStores),
  updateStore: call(IPC.updateStore),
  removeStores: call(IPC.removeStores),

  // --- Finding stores ---------------------------------------------------------
  /** The chains of the bundled store list. */
  catalogue: ask(IPC.catalogue),
  /** Draws stores from it; the same request always draws the same ones. */
  sampleCatalogue: call(IPC.sampleCatalogue),
  parseCsv: call(IPC.parseCsv),
  parseXlsx: call(IPC.parseXlsx),
  geocode: call(IPC.geocode),
  placesAutocomplete: call(IPC.placesAutocomplete),

  // --- Lots, jobs and images --------------------------------------------------
  lotCandidates: call(IPC.lotCandidates),
  buildingOverlay: call(IPC.buildingOverlay),
  startJob: call(IPC.startJob),
  cancelJob: call(IPC.cancelJob),
  listJobs: ask(IPC.listJobs),
  /** Every step of any job, with the store it changed. */
  onJobEvent: on<JobEvent>(IPC_PUSH.jobEvent),
  scanSeries: call(IPC.scanSeries),
  cancelScan: call(IPC.cancelScan),
  getSeries: call(IPC.getSeries),
  sceneBoxes: call(IPC.sceneBoxes),
  reviewScene: call(IPC.reviewScene),
  /** Every image of the watchlist counted by hand, beside the detector. */
  sceneOpinion: call(IPC.sceneOpinion),
  countingAccuracy: call(IPC.countingAccuracy),
  /** Every step of any store's scan. */
  onScanProgress: on<ScanProgress>(IPC_PUSH.scanProgress),

  // --- Fill and share prices --------------------------------------------------
  storeOccupancy: call(IPC.storeOccupancy),
  analysisOverview: call(IPC.analysisOverview),
  analysisChain: call(IPC.analysisChain),
  analysisQuarter: call(IPC.analysisQuarter),
  pickAnnouncement: call(IPC.pickAnnouncement),
  studyStatus: ask(IPC.studyStatus),
  /** Opens the held-out period of these tickers for good. */
  openHeldOut: (tickers: string[]): Promise<IpcResponse["study:openHeldOut"]> =>
    call(IPC.openHeldOut)({ tickers, confirm: "open-held-out-period" }),
  priceStatus: ask(IPC.priceStatus),
  previewPriceFile: call(IPC.previewPriceFile),
  importPriceFile: call(IPC.importPriceFile),
  fetchPrices: call(IPC.fetchPrices),
  /** Confirms a jump of a price as a real move; without it, no return. */
  confirmPriceJump: call(IPC.confirmPriceJump),
  removePrices: call(IPC.removePrices),
  setPriceApiKey: call(IPC.setPriceApiKey),
  deletePriceApiKey: ask(IPC.deletePriceApiKey),
  testPriceApiKey: ask(IPC.testPriceApiKey),
  outcomeStatus: ask(IPC.outcomeStatus),
  previewOutcomeFile: call(IPC.previewOutcomeFile),
  importOutcomeFile: call(IPC.importOutcomeFile),
  removeOutcomes: call(IPC.removeOutcomes),
  outcomeLinks: call(IPC.outcomeLinks),
  proposeOutcomes: call(IPC.proposeOutcomes),

  // --- What leaves the app ----------------------------------------------------
  exportTable: call(IPC.exportTable),
  exportReplication: call(IPC.exportReplication),
  exportReport: call(IPC.exportReport),
  captureView: call(IPC.captureView),
  /** Reveals a file this run exported (main refuses any other path). */
  showExportedFile: call(IPC.showExportedFile),
  writeClipboardText: call(IPC.clipboardWriteText),

  // --- Images on the map ------------------------------------------------------
  selectImagery: call(IPC.imagerySelect),
  imageryTimeline: call(IPC.imageryTimeline),
  /** The image one Wayback version shows at a point and zoom (null: none). */
  waybackImage: call(IPC.imageryWaybackImage),
  testCustomImagery: call(IPC.imageryTestCustom),
  modelStatus: ask(IPC.modelStatus),
  downloadModel: (onChunk: (chunk: ModelDownloadChunk) => void): (() => void) =>
    stream(IPC_STREAM.modelDownload, {}, onChunk),

  // --- Assistant --------------------------------------------------------------
  listConversations: ask(IPC.listConversations),
  loadConversation: call(IPC.loadConversation),
  saveConversation: call(IPC.saveConversation),
  deleteConversation: call(IPC.deleteConversation),
  llmStream: (
    req: LlmStreamRequest,
    onChunk: (chunk: LlmStreamChunk) => void,
  ): (() => void) => stream(IPC_STREAM.llm, { req }, onChunk),
  /** Minimal request with the saved provider. */
  testLlmConnection: ask(IPC.llmTestConnection),
  listLlmModels: ask(IPC.llmListModels),
  /** Which local runtimes (Ollama, LM Studio, llama.cpp) are running. */
  detectLocalRuntimes: ask(IPC.llmDetectLocal),
  searchHfModels: call(IPC.hfSearchModels),
  hfModelFiles: call(IPC.hfModelFiles),
  /** Installs a Hugging Face model through the local Ollama. */
  pullOllamaModel: (
    model: string,
    onChunk: (chunk: OllamaPullChunk) => void,
  ): (() => void) => stream(IPC_STREAM.ollamaPull, { model }, onChunk),
  listAiLog: call(IPC.aiLogList),
  getAiLogEntry: call(IPC.aiLogGet),
  clearAiLog: (): Promise<IpcResponse["aiLog:clear"]> =>
    call(IPC.aiLogClear)({ confirm: "clear-ai-log" }),
  exportAiLog: call(IPC.aiLogExport),

  // --- Settings, updates, data --------------------------------------------------
  getSettings: ask(IPC.getSettings),
  setSettings: (
    settings: IpcRequest["settings:set"]["settings"],
  ): Promise<IpcResponse["settings:set"]> =>
    call(IPC.setSettings)({ settings }),
  setLlmApiKey: call(IPC.setLlmApiKey),
  deleteLlmApiKey: call(IPC.deleteLlmApiKey),
  updateStatus: ask(IPC.updateStatus),
  checkForUpdates: ask(IPC.updateCheck),
  downloadUpdate: ask(IPC.updateDownload),
  installUpdate: ask(IPC.updateInstall),
  onUpdateStatus: on<UpdateStatus>(IPC_PUSH.updateChanged),
  /** Saves a diagnostics report (no watchlists) where the user picks. */
  exportDiagnostics: ask(IPC.diagnosticsExport),
  /** Deletes all local data and restarts the app. */
  resetAllData: (): Promise<IpcResponse["data:resetAll"]> =>
    call(IPC.dataResetAll)({ confirm: "delete-all-data" }),
  /** The machine-wide policy set by IT (read-only). */
  getPolicy: ask(IPC.policyGet),
  createBackup: ask(IPC.backupCreate),
  /** Picks, checks and (after a native confirmation) restores a backup. */
  restoreBackup: (): Promise<IpcResponse["backup:restore"]> =>
    call(IPC.backupRestore)({ confirm: "restore-backup" }),
  clearGeocodingCache: ask(IPC.geocodingCacheClear),

  // --- Proxy credential prompt --------------------------------------------------
  /**
   * A proxy asks for a user name and password (`open`), or such a prompt
   * ended without an answer (`close`). The window answers an `open` once
   * with `answerProxyAuth`.
   */
  onProxyAuth: on<ProxyAuthPush>(IPC_PUSH.proxyAuthRequest),
  answerProxyAuth: call(IPC.proxyAuthAnswer),
};

export type GloApi = typeof api;

contextBridge.exposeInMainWorld("api", api);
