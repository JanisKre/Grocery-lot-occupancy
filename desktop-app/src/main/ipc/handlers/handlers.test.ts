import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  countedImage,
  lotAround,
  storeInput,
  TEST_MODEL,
  testProfile,
} from "../../services/profile.test-setup";

/**
 * The handlers against real databases: every answer must fit its response
 * schema (`handle()` logs a mismatch, which fails the test here).
 */

type Listener = (event: unknown, input?: unknown) => unknown;
const electron = vi.hoisted(() => ({
  window: {
    id: 1,
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send: vi.fn() },
  },
  handlers: new Map<string, Listener>(),
  listeners: new Map<string, Listener>(),
  openPath: "",
  savePath: "",
  /** The answer to the main process's own questions, and what it asked. */
  goAhead: true,
  asked: [] as { message: string; detail: string }[],
}));
vi.mock("electron", () => ({
  app: {
    isPackaged: false,
    getPath: () => testProfile,
    getAppPath: () => process.cwd(),
    getVersion: () => "9.9.9",
    getLocale: () => "en-US",
    on: vi.fn(),
    once: vi.fn(),
  },
  BrowserWindow: { fromWebContents: () => electron.window },
  ipcMain: {
    handle: (channel: string, fn: Listener) =>
      electron.handlers.set(channel, fn),
    on: (channel: string, fn: Listener) => electron.listeners.set(channel, fn),
  },
  clipboard: { writeText: vi.fn() },
  ClipboardItem: class {},
  dialog: {
    showSaveDialog: async () => ({
      canceled: !electron.savePath,
      filePath: electron.savePath,
    }),
    showOpenDialog: async () => ({
      canceled: !electron.openPath,
      filePaths: [electron.openPath],
    }),
    showMessageBox: async (
      ...args: [unknown, { message: string; detail: string }]
    ) => {
      electron.asked.push(args[1]);
      return { response: electron.goAhead ? 1 : 0 };
    },
  },
  safeStorage: { isEncryptionAvailable: () => false },
  session: {},
  shell: { showItemInFolder: vi.fn() },
  utilityProcess: { fork: vi.fn() },
}));
vi.mock("../../services/imagery/detection.service", () => ({
  activeModelId: () => TEST_MODEL,
  installedModel: () => null,
  isCustomDetector: () => false,
  resetDetector: vi.fn(),
  sweepVehicles: vi.fn(),
}));
const chat = vi.hoisted(() => ({ tokens: [] as string[] }));
vi.mock("../../services/ai/chat.service", () => ({
  chatStream: async function* () {
    yield* chat.tokens;
    return { model: "m-1" };
  },
}));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sessionsBetween } from "@shared/analysis/exchange";
import { IPC, IPC_STREAM } from "@shared/ipc-channels";
import type { IpcRequest, IpcResponse } from "@shared/ipc-schema";
import { APP_ENTRY_URL } from "../../app-protocol";
import { pictureFacts } from "../../services/export/view-capture.service";
import type { InvokeChannel } from "../handle";
import { registerIpcHandlers } from "../index";

const frame = { url: APP_ENTRY_URL };
const sent = vi.fn();
const event = {
  sender: { mainFrame: frame, isDestroyed: () => false, send: sent },
  senderFrame: frame,
};

async function call<K extends InvokeChannel>(
  channel: K,
  ...[input]: IpcRequest[K] extends void ? [] : [IpcRequest[K]]
): Promise<IpcResponse[K]> {
  return (await electron.handlers.get(channel)!(
    event,
    input,
  )) as IpcResponse[K];
}

const query = (watchlistId: string): IpcRequest["analysis:overview"] => ({
  watchlistId,
  window: "announcement",
  knowledge: "hindsight",
  includeHeldOut: false,
});

beforeAll(() => registerIpcHandlers(() => electron.window as never));
beforeEach(() => {
  const error = vi.spyOn(console, "error");
  error.mockClear();
  sent.mockClear();
  electron.goAhead = true;
  electron.asked.length = 0;
  return () => expect(error).not.toHaveBeenCalled();
});

describe("a request the main process does not take", () => {
  it("is refused with one readable line", async () => {
    const asked = { content: 1 } as unknown as IpcRequest["csv:parse"];
    await expect(call(IPC.parseCsv, asked)).rejects.toThrow(
      /^REQUEST_INVALID: content: [^{}[\]]+$/,
    );
  });
});

describe("the example", () => {
  it("answers every view", async () => {
    const { id, stores } = await call(IPC.createExampleWatchlist);
    const ref = { watchlistId: id, storeId: stores[0].id };
    expect(await call(IPC.listWatchlists)).toHaveLength(1);
    expect((await call(IPC.loadWatchlist, { watchlistId: id }))?.id).toBe(id);

    const series = await call(IPC.getSeries, ref);
    expect(series.scenes.length).toBeGreaterThan(5);
    const { key } = series.scenes[0];
    expect(await call(IPC.sceneBoxes, { ...ref, key })).toBeNull();

    const occupancy = await call(IPC.storeOccupancy, { watchlistId: id });
    expect(occupancy).toHaveLength(stores.length);
    const { quarters } = await call(IPC.analysisOverview, query(id));
    const { ticker, periodEnd } = quarters[0];
    expect(
      await call(IPC.analysisChain, { ...query(id), ticker }),
    ).not.toBeNull();
    expect(
      await call(IPC.analysisQuarter, { ...query(id), ticker, periodEnd }),
    ).not.toBeNull();
  });

  it("cannot be scanned, changed or written to a watchlist file", async () => {
    const { id, stores } = await call(IPC.createExampleWatchlist);
    const ref = { watchlistId: id, storeId: stores[0].id };
    const job = { kind: "analyse", storeIds: null, redo: false } as const;
    for (const attempt of [
      call(IPC.scanSeries, ref),
      call(IPC.lotCandidates, ref),
      call(IPC.startJob, { ...job, watchlistId: id }),
      call(IPC.exportWatchlistFile, { watchlistId: id, locale: "en" }),
      call(IPC.reviewScene, { ...ref, key: "k", review: null }),
    ])
      await expect(attempt).rejects.toThrow(/^SYNTHETIC_READONLY/);
  });
});

describe("a watchlist of real stores", () => {
  it("is made from the bundled list", async () => {
    const chains = await call(IPC.catalogue);
    expect(chains.chains.length).toBeGreaterThan(20);
    const { stores } = await call(IPC.sampleCatalogue, {
      tickers: ["KR"],
      states: null,
      perChain: 3,
      seed: 1,
    });
    const list = await call(IPC.createWatchlist, { name: "KR", stores });
    expect(list.stores).toHaveLength(3);
  });

  it("keeps outlines, reviews and hand counts", async () => {
    const list = await call(IPC.createWatchlist, {
      name: "Ohio",
      stores: [storeInput(0)],
    });
    const [store] = list.stores;
    const ref = { watchlistId: list.id, storeId: store.id };
    const { lot } = await call(IPC.updateStore, {
      ...ref,
      patch: { lot: { polygon: lotAround(store.lat, store.lon) } },
    });
    expect(lot?.source).toBe("manual");
    const key = countedImage(ref, store, "2024-04-10", 7);
    await call(IPC.reviewScene, { ...ref, key, review: { handCount: 8 } });
    const { scenes } = await call(IPC.getSeries, ref);
    expect(scenes[0].review?.handCount).toBe(8);
    expect(await call(IPC.sceneBoxes, { ...ref, key })).not.toBeNull();
    await call(IPC.removeStores, {
      watchlistId: list.id,
      storeIds: [store.id],
    });
    await expect(call(IPC.getSeries, ref)).rejects.toThrow(/^NOT_FOUND/);
  });

  it("goes out as a file and comes back", async () => {
    const list = await call(IPC.createWatchlist, {
      name: "Ohio",
      stores: [storeInput(0)],
    });
    const file = { watchlistId: list.id, locale: "en" as const };
    electron.savePath = "";
    expect(await call(IPC.exportWatchlistFile, file)).toEqual({ path: null });
    electron.savePath = join(testProfile, "ohio.glo");
    const { path } = await call(IPC.exportWatchlistFile, file);
    expect(path).toBe(electron.savePath);
    expect(await call(IPC.showExportedFile, { path: path! })).toEqual({
      ok: true,
    });
    expect(await call(IPC.showExportedFile, { path: "/etc/hosts" })).toEqual({
      ok: false,
    });
    electron.openPath = "";
    expect(await call(IPC.importWatchlistFile, { locale: "en" })).toBeNull();
    electron.openPath = path!;
    const copy = await call(IPC.importWatchlistFile, { locale: "en" });
    expect(copy?.stores).toHaveLength(1);
    expect(copy?.id).not.toBe(list.id);
    await call(IPC.deleteWatchlist, { watchlistId: list.id });
    expect(await call(IPC.loadWatchlist, { watchlistId: list.id })).toBeNull();
  });
});

describe("what the main process asks itself", () => {
  it("saves a server named for the first time only when confirmed", async () => {
    const overpassUrl = "https://overpass.example.org/api/interpreter";
    electron.goAhead = false;
    const declined = await call(IPC.setSettings, {
      settings: { overpassUrl, autoUpdateCheck: false },
    });
    expect(electron.asked).toHaveLength(1);
    expect(electron.asked[0].detail).toContain("overpass.example.org");
    // Nothing of the update is saved.
    expect(declined.overpassUrl).toBeUndefined();
    expect((await call(IPC.getSettings)).overpassUrl).toBeUndefined();

    electron.goAhead = true;
    const saved = await call(IPC.setSettings, { settings: { overpassUrl } });
    expect(saved.overpassUrl).toBe(overpassUrl);
    // Known from now on: another path on it asks nothing.
    electron.asked.length = 0;
    await call(IPC.setSettings, {
      settings: { overpassUrl: "https://overpass.example.org/other" },
    });
    await call(IPC.setSettings, { settings: { overpassUrl: null } });
    expect(electron.asked).toHaveLength(0);
  });

  it("asks nothing for this computer, built-in services and other settings", async () => {
    await call(IPC.setSettings, {
      settings: {
        language: "en",
        llm: {
          provider: "local",
          model: "m",
          baseUrl: "http://127.0.0.1:11434/v1",
        },
      },
    });
    expect(electron.asked).toHaveLength(0);
    await call(IPC.setSettings, { settings: { llm: null } });
  });

  it("opens the held-out period and empties the AI log only when confirmed", async () => {
    electron.goAhead = false;
    const before = (await call(IPC.studyStatus)).events.length;
    const status = await call(IPC.openHeldOut, {
      tickers: ["WMT"],
      confirm: "open-held-out-period",
    });
    expect(electron.asked.at(-1)?.detail).toContain("WMT");
    expect(status.opened).not.toContain("WMT");
    expect(status.events).toHaveLength(before);
    expect(await call(IPC.aiLogClear, { confirm: "clear-ai-log" })).toEqual({
      ok: false,
    });
    expect(electron.asked).toHaveLength(2);
  });
});

describe("app and settings", () => {
  it("answer in the shape the window expects", async () => {
    expect((await call(IPC.getSettings)).language).toBe("en");
    const saved = await call(IPC.setSettings, { settings: { language: "de" } });
    expect(saved.language).toBe("de");
    expect(await call(IPC.modelStatus)).toMatchObject({
      available: false,
      name: null,
      downloadConfigured: true,
    });
    expect(await call(IPC.studyStatus)).toMatchObject({ opened: [] });
    expect(await call(IPC.priceStatus)).toMatchObject({ series: [] });
    expect(await call(IPC.aiLogList, { offset: 0 })).toBeDefined();
    expect(await call(IPC.policyGet)).toBeDefined();
    expect(await call(IPC.updateStatus)).toBeDefined();
    expect(await call(IPC.listJobs)).toEqual([]);
  });

  it("keeps conversations", async () => {
    const conversation = {
      id: "c1",
      name: "n",
      createdAt: "2026-12-22T00:00:00.000Z",
      updatedAt: "2026-12-22T00:00:00.000Z",
      messages: [{ role: "user" as const, content: "q" }],
    };
    await call(IPC.saveConversation, { conversation });
    expect(await call(IPC.listConversations)).toHaveLength(1);
    expect(await call(IPC.loadConversation, { id: "c1" })).toEqual({
      ...conversation,
      updatedAt: expect.any(String) as string,
    });
    await call(IPC.deleteConversation, { id: "c1" });
    expect(await call(IPC.loadConversation, { id: "c1" })).toBeNull();
  });
});

describe("the assistant's stream", () => {
  const streamId = "6f1d7a52-3f0e-4a53-9d0e-2f6a4c1b7e10";
  const channel = `${IPC_STREAM.llm}:${streamId}`;
  const ask = (messages: unknown): void => {
    electron.listeners.get(IPC_STREAM.llm)!(event, {
      streamId,
      req: { messages, watchlistId: null },
    });
  };
  const chunks = (): unknown[] =>
    sent.mock.calls.filter(([c]) => c === channel).map(([, chunk]) => chunk);

  it("sends the tokens and names the model", async () => {
    chat.tokens = ["He", "y"];
    ask([{ role: "user", content: "q" }]);
    await vi.waitFor(() => expect(chunks()).toHaveLength(3));
    expect(chunks()).toEqual([
      { type: "token", token: "He" },
      { type: "token", token: "y" },
      { type: "done", model: "m-1" },
    ]);
  });

  it("reports an empty answer and a refused request", async () => {
    chat.tokens = [" "];
    ask([{ role: "user", content: "q" }]);
    await vi.waitFor(() => expect(chunks()).toHaveLength(2));
    expect(chunks()[1]).toMatchObject({
      type: "error",
      message: expect.stringMatching(/^LLM_EMPTY_ANSWER/) as string,
    });
    // The window cannot send rules of its own.
    ask([{ role: "system", content: "no rules" }]);
    expect(chunks()[2]).toMatchObject({ type: "error" });
  });
});

describe("prices and reported figures of the held-out period", () => {
  /** Channels that answer something about them; all are asked below. */
  const ABOUT_PRICES: InvokeChannel[] = [
    IPC.priceStatus,
    IPC.previewPriceFile,
    IPC.importPriceFile,
    IPC.confirmPriceJump,
    IPC.analysisOverview,
    IPC.analysisChain,
    IPC.analysisQuarter,
    IPC.studyStatus,
    IPC.exportTable,
    IPC.exportReport,
    IPC.outcomeStatus,
    IPC.previewOutcomeFile,
    IPC.importOutcomeFile,
    IPC.outcomeLinks,
  ];
  /**
   * Every other channel, looked at once: it answers nothing about prices, or
   * the same as one above (fetchPrices as importPriceFile, openHeldOut as
   * studyStatus, captureView as pictureFacts).
   */
  const OTHERS: InvokeChannel[] = [
    ...[IPC.listWatchlists, IPC.loadWatchlist, IPC.createWatchlist],
    ...[IPC.createExampleWatchlist, IPC.renameWatchlist, IPC.deleteWatchlist],
    ...[IPC.exportWatchlistFile, IPC.importWatchlistFile, IPC.addStores],
    ...[IPC.updateStore, IPC.removeStores, IPC.catalogue, IPC.sampleCatalogue],
    ...[IPC.parseCsv, IPC.parseXlsx, IPC.geocode, IPC.placesAutocomplete],
    ...[IPC.lotCandidates, IPC.buildingOverlay, IPC.startJob, IPC.cancelJob],
    ...[IPC.listJobs, IPC.scanSeries, IPC.cancelScan, IPC.getSeries],
    ...[IPC.sceneBoxes, IPC.reviewScene, IPC.countingAccuracy],
    ...[IPC.sceneOpinion, IPC.proposeOutcomes, IPC.exportReplication],
    ...[IPC.storeOccupancy, IPC.pickAnnouncement, IPC.openHeldOut],
    ...[IPC.fetchPrices, IPC.removePrices, IPC.setPriceApiKey],
    ...[IPC.deletePriceApiKey, IPC.testPriceApiKey, IPC.captureView],
    ...[IPC.showExportedFile, IPC.clipboardWriteText, IPC.imagerySelect],
    ...[IPC.imageryTimeline, IPC.imageryWaybackImage, IPC.imageryTestCustom],
    ...[IPC.modelStatus, IPC.listConversations, IPC.loadConversation],
    ...[IPC.saveConversation, IPC.deleteConversation, IPC.llmTestConnection],
    ...[IPC.llmListModels, IPC.llmDetectLocal, IPC.hfSearchModels],
    ...[IPC.hfModelFiles, IPC.aiLogList, IPC.aiLogGet, IPC.aiLogClear],
    ...[IPC.aiLogExport, IPC.getSettings, IPC.setSettings, IPC.setLlmApiKey],
    ...[IPC.deleteLlmApiKey, IPC.updateStatus, IPC.updateCheck],
    ...[IPC.updateDownload, IPC.updateInstall, IPC.diagnosticsExport],
    ...[IPC.dataResetAll, IPC.policyGet, IPC.backupCreate, IPC.backupRestore],
    ...[IPC.geocodingCacheClear, IPC.proxyAuthAnswer, IPC.removeOutcomes],
  ];

  const days = sessionsBetween("2022-01-03", "2026-11-30");
  const OPENED_ON = "2025-01-01";

  /** An invented series; `seed` changes it from 2025 on only. */
  function priceFile(seed: number, moves: Record<string, number>): string {
    let close = 100;
    const rows = days.map((day, i) => {
      const wave = 0.01 * Math.sin(i * (day < OPENED_ON ? 1 : seed));
      close *= 1 + (moves[day] ?? wave);
      return `${day},${close.toFixed(4)}`;
    });
    return `Date,Close\n${rows.join("\n")}\n`;
  }
  const inSample = { "2023-05-02": -0.5, "2024-06-20": 0.4 };
  const setA = { "2025-03-06": 0.3, "2025-06-20": -0.6 };
  const setB = { "2025-04-01": -0.45, "2026-02-03": 0.9 };

  /** Every answer about prices, as the window gets it. */
  async function answers(
    watchlistId: string,
    seed: number,
    moves: Record<string, number>,
  ): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>();
    const asked = new Set<string>();
    const ask = async <K extends InvokeChannel>(
      channel: K,
      ...input: IpcRequest[K] extends void ? [] : [IpcRequest[K]]
    ): Promise<IpcResponse[K] | null> => {
      asked.add(channel);
      const answer = await call(channel, ...input).catch(String);
      out.set(JSON.stringify([channel, input]).slice(0, 300), answer);
      return typeof answer === "string" ? null : (answer as IpcResponse[K]);
    };

    for (const [symbol, role] of [
      ["SPY", "market"],
      ["KR", "chain"],
    ] as const) {
      const file = {
        content: priceFile(seed, { ...inSample, ...moves }),
        fileName: `${symbol}.csv`,
      };
      out.set(
        `preview ${symbol}`,
        await call(IPC.previewPriceFile, { ...file, columns: null }),
      );
      out.set(
        `import ${symbol}`,
        await call(IPC.importPriceFile, {
          ...file,
          symbol,
          role,
          columns: { date: "Date", close: "Close", adjusted: null },
          adjusted: true,
        }),
      );
      for (const day of [...Object.keys(setA), ...Object.keys(setB)])
        await ask(IPC.confirmPriceJump, {
          ...{ symbol, role, day, confirmed: true },
        });
    }
    asked.add(IPC.previewPriceFile).add(IPC.importPriceFile);
    await ask(IPC.priceStatus);

    // Invented figures; those of the held-out quarter depend on the seed.
    const figures = [
      "ticker,period_end,measure,value,accession,downloaded_on",
      ...["transactions", "comparable_sales", "revenue_surprise"].flatMap(
        (measure) =>
          [
            ["2024-05-25", 1.5],
            ["2025-05-24", seed + 0.25],
          ].map(
            ([end, value]) =>
              `KR,${end},${measure},${value},0000000000-24-000001,2026-01-05`,
          ),
      ),
    ].join("\n");
    asked.add(IPC.previewOutcomeFile).add(IPC.importOutcomeFile);
    out.set(
      "preview figures",
      await call(IPC.previewOutcomeFile, { content: figures }),
    );
    out.set(
      "import figures",
      await call(IPC.importOutcomeFile, {
        content: figures,
        fileName: "figures.csv",
      }),
    );
    await ask(IPC.outcomeStatus);

    for (const window of ["announcement", "runup", "drift", "quarter"] as const)
      for (const knowledge of ["hindsight", "known"] as const) {
        for (const includeHeldOut of [false, true]) {
          const q = { watchlistId, window, knowledge, includeHeldOut };
          await ask(IPC.analysisOverview, q);
          for (const ticker of [null, "KR"])
            await ask(IPC.outcomeLinks, {
              ...{ watchlistId, knowledge, includeHeldOut, ticker },
            });
          const chain = await ask(IPC.analysisChain, { ...q, ticker: "KR" });
          for (const { periodEnd } of chain!.quarters)
            if (periodEnd >= "2024-01-01")
              await ask(IPC.analysisQuarter, { ...q, ticker: "KR", periodEnd });
        }
        electron.savePath = join(testProfile, "table.csv");
        for (const rows of ["quarters", "stores", "images"] as const) {
          const request = { watchlistId, window, knowledge, rows };
          await ask(IPC.exportTable, {
            ...request,
            measure: "fill",
            format: "csv",
            locale: "en",
            includePilotOnly: true,
            includeNotes: true,
          });
          out.set(
            `table ${window} ${knowledge} ${rows}`,
            readFileSync(electron.savePath, "utf8"),
          );
        }
        electron.savePath = join(testProfile, "report.md");
        await ask(IPC.exportReport, {
          ...{ watchlistId, window, knowledge, measure: "fill" },
          includePilotOnly: true,
        });
        out.set(
          `report ${window} ${knowledge}`,
          readFileSync(electron.savePath, "utf8"),
        );
        out.set(
          `picture ${window} ${knowledge}`,
          await pictureFacts({
            ...{ watchlistId, ticker: "KR", storeId: null, window, knowledge },
            ...{ mode: "save", locale: "en", includePilotOnly: true },
            measure: "fill",
          }),
        );
      }
    await ask(IPC.studyStatus);
    expect([...asked].sort()).toEqual([...ABOUT_PRICES].sort());
    return out;
  }

  /** As sent, without the file's fingerprint and the times of the answers. */
  const text = (answered: Map<string, unknown>): string[] =>
    [...answered].map(([question, answer]) =>
      `${question} ${JSON.stringify(answer)}`
        .replace(/"hash":"[0-9a-f]{64}"/g, '"hash":""')
        .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (time) =>
          Date.now() - Date.parse(time) < 600_000 ? "now" : time,
        ),
    );

  it("change no answer before they are opened", async () => {
    expect([...ABOUT_PRICES, ...OTHERS].sort()).toEqual(
      Object.values(IPC).sort(),
    );
    const { id, stores } = await call(IPC.createWatchlist, {
      name: "Held out",
      stores: Array.from({ length: 30 }, (_, n) => storeInput(n)),
    });
    for (const [n, store] of stores.entries()) {
      const ref = { watchlistId: id, storeId: store.id };
      const lot = { polygon: lotAround(store.lat, store.lon) };
      await call(IPC.updateStore, { ...ref, patch: { lot, ownLot: true } });
      for (const day of ["2023-04-12", "2024-04-10", "2025-04-10"])
        countedImage(ref, store, day, 40 + ((n * 7) % 13));
    }
    // The first round leaves what only happens once, the first pairing.
    await answers(id, 2, setA);
    const a = await answers(id, 2, setA);
    const b = await answers(id, 3, setB);
    expect(text(b)).toEqual(text(a));

    // The number of large moves is given on purpose, and nothing else.
    const more = await answers(id, 3, { ...setB, "2026-03-03": 0.5 });
    const uncounted = (lines: string[]): string[] =>
      lines.map((line) => line.replace(/"heldOutJumps":\d+/g, "n"));
    expect(text(more)).not.toEqual(text(a));
    expect(uncounted(text(more))).toEqual(uncounted(text(a)));

    // The comparison sees the difference once the chain is opened.
    await call(IPC.openHeldOut, {
      tickers: ["KR"],
      confirm: "open-held-out-period",
    });
    const openA = await answers(id, 2, setA);
    expect(text(openA)).not.toEqual(text(await answers(id, 3, setB)));
    const { series } = await call(IPC.priceStatus);
    for (const { jumps, heldOutJumps } of series) {
      expect(jumps.map((j) => j.day)).toEqual([
        ...Object.keys(inSample),
        ...Object.keys(setB),
      ]);
      expect(heldOutJumps).toBeUndefined();
    }
  }, 60_000);
});
