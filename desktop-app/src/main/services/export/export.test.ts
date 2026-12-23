import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  countedImage,
  lotAround,
  storeInput,
  TEST_MODEL,
  testProfile,
} from "../profile.test-setup";
import { readXlsxSheets } from "../io/xlsx-read";

const mocks = vi.hoisted(() => ({
  savePath: "",
  clipboard: vi.fn(async () => undefined),
}));
vi.mock("electron", () => ({
  app: {
    getPath: () => testProfile,
    getAppPath: () => process.cwd(),
    getVersion: () => "9.9.9",
    getLocale: () => "en",
    isPackaged: false,
  },
  utilityProcess: {},
  shell: {},
  clipboard: { write: mocks.clipboard },
  ClipboardItem: class {
    constructor(readonly items: Record<string, Blob>) {}
  },
  dialog: {
    showSaveDialog: async () =>
      mocks.savePath
        ? { canceled: false, filePath: mocks.savePath }
        : { canceled: true },
  },
}));
vi.mock("../imagery/detection.service", () => ({
  activeModelId: () => TEST_MODEL,
  isCustomDetector: () => false,
  sweepVehicles: vi.fn(),
}));

import type { CaptureRequest, ExportTableRequest } from "@shared/types";
import { analysisOverview } from "../analysis/analysis.service";
import {
  createExample,
  createWatchlist,
  updateStore,
} from "../watchlists/watchlists.service";
import { createHash } from "node:crypto";
import { readZipEntries } from "../io/zip";
import {
  exportReplication,
  IMAGE_COLUMNS,
  replicationFiles,
} from "./replication.service";
import { buildReport, exportReport } from "./report.service";
import { buildTable, exportTable, toCsv } from "./table-export.service";
import type { Table } from "./table-rows";
import { LIMITATION_TEXT, PILOT_ONLY_NOTICE } from "./texts";
import { captureView, footerLines, pictureFacts } from "./view-capture.service";

let mixed: string;
let example: string;
const request = (
  change: Partial<ExportTableRequest> = {},
): ExportTableRequest => ({
  watchlistId: mixed,
  format: "csv",
  rows: "images",
  window: "announcement",
  knowledge: "hindsight",
  measure: "fill",
  includePilotOnly: false,
  includeNotes: true,
  locale: "en",
  ...change,
});

/** One image by Esri and one of the user's own, for the same lot. */
beforeAll(() => {
  const { id, stores } = createWatchlist("Ohio", [
    storeInput(0, { notes: '=HYPERLINK("x")' }),
  ]);
  mixed = id;
  const [store] = stores;
  const ref = { watchlistId: id, storeId: store.id };
  updateStore(ref, { lot: { polygon: lotAround(store.lat, store.lon) } });
  countedImage(ref, store, "2024-04-10", 60);
  countedImage(ref, store, "2024-04-20", 90, "custom");
  example = createExample().id;
});

describe("tables", () => {
  it("leave counts from Esri images out unless they are asked for", async () => {
    const cleared = await buildTable(request());
    expect(cleared.withheld).toBe(1);
    expect([...cleared.table.rows.values()].map((r) => r.count)).toEqual([90]);

    const all = await buildTable(request({ includePilotOnly: true }));
    expect(all.withheld).toBe(0);
    expect(
      [...all.table.rows.values()].map((r) => [r.count, r.notice]).sort(),
    ).toEqual([
      [60, PILOT_ONLY_NOTICE],
      [90, null],
    ]);
  });

  it("compute quarters and stores again from the images that may leave", async () => {
    const table = (
      rows: "quarters" | "stores",
      includePilotOnly: boolean,
    ): ReturnType<typeof buildTable> =>
      buildTable(request({ rows, includePilotOnly }));
    const quarters = await table("quarters", true);
    expect([...quarters.table.rows.values()]).toMatchObject([
      { ticker: "KR", periodEnd: "2024-05-25", levelStores: 1 },
    ]);
    const without = await table("quarters", false);
    expect(without.withheld).toBe(1);
    expect(without.table.rows.size).toBe(0);
    const all = await table("stores", true);
    expect([...all.table.rows.values()]).toMatchObject([
      { imagesUsed: 1, latestCount: 60, notice: PILOT_ONLY_NOTICE },
    ]);
  });

  it("say of a shared lot that its fill is not in the figures", async () => {
    const { id, stores } = createWatchlist("Shared", [storeInput(0)]);
    const [store] = stores;
    const ref = { watchlistId: id, storeId: store.id };
    const lot = { polygon: lotAround(store.lat, store.lon) };
    updateStore(ref, { lot, ownLot: false });
    countedImage(ref, store, "2024-04-10", 60);
    const table = (includePilotOnly: boolean): ReturnType<typeof buildTable> =>
      buildTable(
        request({ watchlistId: id, rows: "stores", includePilotOnly }),
      );
    expect([...(await table(true)).table.rows.values()]).toMatchObject([
      { imagesUsed: 0, excluded: "shared-lot", latestCount: 60 },
    ]);
    expect((await table(false)).withheld).toBe(1);
  });

  it("never let a note run as a formula", async () => {
    const csv = toCsv(
      await buildTable(request({ rows: "stores", includePilotOnly: true })),
      "en",
    );
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).not.toMatch(/(^|,)"?=/m);
  });

  it("carry source, detector, threshold and limits on every row", async () => {
    for (const row of (await buildTable(request())).table.rows.values())
      expect(row).toMatchObject({
        imageSource: "Own images (test)",
        captureDate: "2024-04-20",
        resolution: "0.15",
        detector: TEST_MODEL,
        threshold: 0.3,
        synthetic: false,
        limitations: expect.any(String) as string,
      });
  });

  it("say how many rows were withheld, in the CSV on every row", async () => {
    const [header, row] = toCsv(await buildTable(request()), "en").split(
      "\r\n",
    );
    expect(
      header.endsWith(",Rows of this file withheld (pilot-only images)"),
    ).toBe(true);
    expect(row.endsWith(",1")).toBe(true);
  });

  it("speak of prices only where there are returns", async () => {
    const of = async (rows: ExportTableRequest["rows"]): Promise<Table> =>
      (await buildTable(request({ rows, includePilotOnly: true }))).table;
    for (const rows of ["stores", "images"] as const) {
      const table = await of(rows);
      expect(table.columns).not.toContain("priceSource");
      for (const row of table.rows.values())
        expect(row.limitations).not.toMatch(/Share moves|dividends/);
    }
    const quarters = await of("quarters");
    expect(quarters.columns).toContain("priceSource");
    expect([...quarters.rows.values()][0].limitations).toContain(
      "Share moves not market-adjusted",
    );
  });

  it("mark the points of both estimates like the overview does", async () => {
    const { rows } = (
      await buildTable(request({ watchlistId: example, rows: "quarters" }))
    ).table;
    const { chains, pooled } = await analysisOverview({
      watchlistId: example,
      window: "announcement",
      knowledge: "hindsight",
      includeHeldOut: false,
    });
    const all = [...rows.values()];
    expect(all.filter((r) => r.inPooled)).toHaveLength(pooled.n);
    expect(all.filter((r) => r.inEstimate)).toHaveLength(
      chains.reduce((sum, c) => sum + c.quarters, 0),
    );
    expect(all.every((r) => r.inPooled === (r.leftOut == null))).toBe(true);
  });

  it("carry the measure of fill they were asked for, and its name", async () => {
    const measured = async (
      measure: ExportTableRequest["measure"],
      rows: ExportTableRequest["rows"] = "quarters",
    ): Promise<{ named: unknown[]; levels: unknown[]; columns: string[] }> => {
      const { table } = await buildTable(
        request({ watchlistId: example, rows, measure }),
      );
      const all = [...table.rows.values()];
      return {
        named: [...new Set(all.map((r) => r.measure))],
        levels: all.map((r) => r.level ?? r.levelAgainst ?? null),
        columns: [...table.columns],
      };
    };
    const counted = await measured("fill");
    const adjusted = await measured("day-adjusted");
    const against = await measured("scene-adjusted");
    expect(counted.named).toEqual(["as counted"]);
    expect(adjusted.named).toEqual(["adjusted for weekday and holidays"]);
    expect(against.named).toEqual([
      "less the lots of other chains in the same image",
    ]);
    expect(adjusted.levels).not.toEqual(counted.levels);
    // A difference in points is not written under "Fill (%)".
    expect(against.columns).toContain("levelAgainst");
    expect(against.columns).not.toContain("level");
    // One store has no quarter to be adjusted in, and says so.
    expect(await measured("day-adjusted", "stores")).toEqual(
      await measured("fill", "stores"),
    );
    expect((await measured("scene-adjusted", "images")).named).toEqual([
      "as counted",
    ]);
  });

  it("mark every row of the example as synthetic", async () => {
    const { rows } = (
      await buildTable(request({ watchlistId: example, rows: "quarters" }))
    ).table;
    expect(rows.size).toBeGreaterThan(50);
    expect([...rows.values()].every((r) => r.synthetic === true)).toBe(true);
  });

  it("are written as CSV and Excel, or not at all when cancelled", async () => {
    const dir = mkdtempSync(join(testProfile, "export-"));
    mocks.savePath = "";
    await expect(exportTable(null, request())).resolves.toEqual({
      path: null,
      rows: 0,
      withheld: 1,
    });
    mocks.savePath = join(dir, "a.csv");
    await expect(exportTable(null, request())).resolves.toMatchObject({
      path: mocks.savePath,
      rows: 1,
    });
    const csv = readFileSync(mocks.savePath, "utf8").split("\r\n");
    expect(csv).toHaveLength(3);
    mocks.savePath = join(dir, "a.xlsx");
    await exportTable(null, request({ format: "xlsx" }));
    const sheets = readXlsxSheets(readFileSync(mocks.savePath));
    expect(sheets.map((sheet) => sheet.name)).toEqual(["Data", "About"]);
    const [data, about] = sheets.map((sheet) => sheet.read());
    expect(data).toHaveLength(2);
    // The same columns as the CSV, less its last one: what the Excel file
    // says on its own sheet.
    expect(data[0].slice(0, 3)).toEqual(["Ticker", "Chain", "Store"]);
    expect(csv[0]).toContain(`"${data[0][9]}"`);
    expect(data[1][2]).toBe(csv[1].split(",")[2]);
    expect(about.length).toBeGreaterThanOrEqual(3);
  });
});

describe("the replication package", () => {
  const text = (
    files: Awaited<ReturnType<typeof replicationFiles>>["files"],
    name: string,
  ): string => files.find((f) => f.name === name)!.data.toString("utf8");

  it("holds the images the change rests on, the app's result and their hashes", async () => {
    const { files, images, withheld } = await replicationFiles({
      watchlistId: example,
      includePilotOnly: false,
    });
    expect(withheld).toBe(0);
    const [header, ...rows] = text(files, "images.csv").trimEnd().split("\n");
    expect(header).toBe(IMAGE_COLUMNS.join(","));
    expect(rows).toHaveLength(images);
    expect(images).toBeGreaterThan(100);
    // Every row reads as research/measurement/fill.py reads it.
    for (const row of rows.slice(0, 50)) {
      const cells = row.split(",");
      expect(cells).toHaveLength(IMAGE_COLUMNS.length);
      expect(cells[2]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["orthophoto", "satellite"]).toContain(cells[4]);
      expect(Number(cells[7])).toBeGreaterThan(0);
    }
    const overview = await analysisOverview({
      watchlistId: example,
      window: "announcement",
      knowledge: "hindsight",
      includeHeldOut: false,
    });
    const quarters = text(files, "firm_quarters.csv").trimEnd().split("\n");
    expect(quarters[0]).toBe(
      "ticker,period_end,measure,weights,pairs,delta,se",
    );
    expect(quarters).toHaveLength(
      1 + overview.quarters.filter((q) => q.change.value != null).length,
    );
    const ends = text(files, "fiscal_periods.csv").trimEnd().split("\n");
    expect(ends[0]).toBe("ticker,period_end");
    for (const quarter of quarters.slice(1))
      expect(ends).toContain(quarter.split(",").slice(0, 2).join(","));
    const manifest = JSON.parse(text(files, "manifest.json")) as {
      synthetic: boolean;
      images: number;
      files: Array<{ name: string; sha256: string }>;
    };
    expect(manifest).toMatchObject({ synthetic: true, images });
    for (const { name, sha256 } of manifest.files)
      expect(createHash("sha256").update(text(files, name)).digest("hex")).toBe(
        sha256,
      );
    expect(text(files, "README.txt")).toMatch(/^SYNTHETIC EXAMPLE/);
    // No price, return or reported figure in a table.
    expect(
      text(files, "images.csv") + text(files, "firm_quarters.csv"),
    ).not.toMatch(/return|price|sales/i);
  });

  it("leaves counts from Esri images out unless asked for, and says how many", async () => {
    const cleared = await replicationFiles({
      watchlistId: mixed,
      includePilotOnly: false,
    });
    const all = await replicationFiles({
      watchlistId: mixed,
      includePilotOnly: true,
    });
    expect(all.withheld).toBe(0);
    expect(all.images - cleared.images).toBe(cleared.withheld);
    expect(JSON.parse(text(all.files, "manifest.json"))).toMatchObject({
      pilotOnlyImages: cleared.withheld,
      withheldPilotOnlyImages: 0,
    });
    expect(JSON.parse(text(cleared.files, "manifest.json"))).toMatchObject({
      pilotOnlyImages: 0,
      withheldPilotOnlyImages: cleared.withheld,
    });
  });

  it("is written as one ZIP file, or not at all when cancelled", async () => {
    const dir = mkdtempSync(join(testProfile, "replication-"));
    const ask = { watchlistId: example, includePilotOnly: false };
    mocks.savePath = "";
    await expect(exportReplication(null, ask)).resolves.toMatchObject({
      path: null,
      images: 0,
    });
    mocks.savePath = join(dir, "r.zip");
    const result = await exportReplication(null, ask);
    expect(result.path).toBe(mocks.savePath);
    expect(
      readZipEntries(readFileSync(mocks.savePath)).map((e) => e.name),
    ).toEqual([
      "images.csv",
      "fiscal_periods.csv",
      "firm_quarters.csv",
      "manifest.json",
      "README.txt",
    ]);
  });
});

describe("the report draft", () => {
  const ask = (watchlistId: string, includePilotOnly = false) =>
    ({
      watchlistId,
      window: "announcement",
      knowledge: "hindsight",
      measure: "fill",
      includePilotOnly,
    }) as const;

  it("states data, measurement, every chain and the limits, and no advice", async () => {
    const { markdown, chains } = await buildReport(ask(example));
    const overview = await analysisOverview({
      watchlistId: example,
      window: "announcement",
      knowledge: "hindsight",
      includeHeldOut: false,
    });
    expect(chains).toBe(overview.chains.length);
    expect(markdown).toMatch(/^# .*draft of methods and results\n/);
    expect(markdown).toContain("SYNTHETIC EXAMPLE");
    for (const heading of ["Question", "Data", "Measurement", "Results"])
      expect(markdown).toContain(`## ${heading}`);
    for (const { chain } of overview.chains) expect(markdown).toContain(chain);
    for (const code of overview.provenance.limitations)
      expect(markdown).toContain(LIMITATION_TEXT[code].en);
    expect(markdown).toContain("Returns of the held-out period.");
    expect(markdown).not.toMatch(/undefined|NaN|\[object|\b(buy|sell)\b/i);
  });

  it("rests on Esri images only when asked", async () => {
    const cleared = (await buildReport(ask(mixed))).markdown;
    const all = (await buildReport(ask(mixed, true))).markdown;
    expect(cleared).not.toContain(LIMITATION_TEXT["esri-pilot-only"].en);
    expect(all).toContain(LIMITATION_TEXT["esri-pilot-only"].en);
  });

  it("is written as a Markdown file, or not at all when cancelled", async () => {
    mocks.savePath = "";
    await expect(exportReport(null, ask(example))).resolves.toEqual({
      path: null,
    });
    mocks.savePath = join(mkdtempSync(join(testProfile, "report-")), "r.md");
    await exportReport(null, ask(example));
    expect(readFileSync(mocks.savePath, "utf8")).toMatch(/^# /);
  });
});

describe("pictures", () => {
  const png = (): Promise<Buffer> =>
    sharp({
      create: { width: 800, height: 200, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();

  /** A window whose page marked `cards` cards of 400 × 100 CSS pixels. */
  function windowWith(
    cards: number,
    fail = false,
  ): {
    window: never;
    sent: string[];
    styles: Record<"insertCSS" | "removeInsertedCSS", ReturnType<typeof vi.fn>>;
    isAttached: () => boolean;
  } {
    const sent: string[] = [];
    let attached = false;
    const styles = { insertCSS: vi.fn(), removeInsertedCSS: vi.fn() };
    styles.insertCSS.mockResolvedValue("css");
    styles.removeInsertedCSS.mockResolvedValue(undefined);
    const answers: Record<string, () => unknown> = {
      "DOM.getDocument": () => ({ root: { nodeId: 1 } }),
      "DOM.querySelectorAll": () => ({
        nodeIds: Array.from({ length: cards }, (_, i) => i + 2),
      }),
      "DOM.getBoxModel": () => ({
        model: { border: [0, 0, 400, 0, 400, 100, 0, 100] },
      }),
      "Page.captureScreenshot": async () => {
        if (fail) throw new Error("no picture");
        return { data: (await png()).toString("base64") };
      },
    };
    const window = {
      webContents: {
        ...styles,
        isDestroyed: () => false,
        debugger: {
          attach: () => (attached = true),
          detach: () => (attached = false),
          isAttached: () => attached,
          sendCommand: async (method: string) => {
            sent.push(method);
            return answers[method]?.() ?? {};
          },
        },
      },
    };
    return {
      window: window as never,
      sent,
      styles,
      isAttached: () => attached,
    };
  }

  const capture = (change: Partial<CaptureRequest> = {}): CaptureRequest => ({
    mode: "save",
    watchlistId: mixed,
    ticker: "KR",
    storeId: null,
    window: "announcement",
    knowledge: "hindsight",
    measure: "fill",
    includePilotOnly: true,
    locale: "en",
    ...change,
  });
  const footer = async (
    change: Partial<CaptureRequest> = {},
  ): Promise<string> =>
    footerLines(await pictureFacts(capture(change)), "en").join("\n");

  it("say what they show, from which images and with what limits", async () => {
    const text = await footer();
    expect(text).toContain("Kroger (KR). Share move: around the report");
    expect(text).toContain(
      "All images, in hindsight: includes images published after",
    );
    expect(text).toContain("Vantor");
    expect(text).toContain(PILOT_ONLY_NOTICE);
    expect(text).toContain(TEST_MODEL);
    expect(await footer({ knowledge: "known" })).toContain(
      "Known before: only images published before the window",
    );
    // The images are taken during the fiscal quarter: neither applies.
    expect(await footer({ window: "quarter" })).not.toContain("hindsight");
    const fill = await footer({ window: null });
    for (const word of ["Share move:", "Prices:", "Market series"])
      expect(fill).not.toContain(word);
  });

  it("name a measure of fill other than the one counted", async () => {
    const shown = { watchlistId: example, ticker: "EX1" };
    expect(await footer(shown)).not.toContain("Fill of the quarters");
    expect(await footer({ ...shown, measure: "day-adjusted" })).toContain(
      "Fill of the quarters: adjusted for weekday and holidays",
    );
    expect(
      await footer({
        ...shown,
        storeId: "example-ex1-1",
        window: null,
        measure: "day-adjusted",
      }),
    ).not.toContain("Fill of the quarters");
  });

  it("count the chain's own images and name its own price source", async () => {
    const one = await footer({ watchlistId: example, ticker: "EX1" });
    expect(one).toContain("Synthetic example: invented chains");
    expect(one).toContain("Northfield Market (EX1)");
    expect(one).toContain("Prices: EX1: Synthetic example, 2026-12-18");
    expect(one).toContain("Market series: MK1");
    const all = await footer({ watchlistId: example, ticker: null });
    expect(all).toContain("All chains");
    const images = (text: string): number =>
      Number(/Synthetic image \(([\d,]+)\)/.exec(text)![1].replaceAll(",", ""));
    expect(images(one)).toBeGreaterThan(1_000);
    expect(images(all)).toBeGreaterThan(8 * images(one));
    expect(await footer({ watchlistId: example, ticker: "EX7" })).toContain(
      "Prices: none",
    );
    const storeId = "example-ex1-1";
    expect(
      await footer({
        watchlistId: example,
        ticker: "EX1",
        storeId,
        window: null,
      }),
    ).toContain("Northfield Market 1");
  });

  it("are worded like the interface in every language", async () => {
    const facts = await pictureFacts(
      capture({ watchlistId: example, ticker: "EX1" }),
    );
    const de = footerLines(facts, "de").join("\n");
    expect(de).toContain("Synthetisches Bild (1.");
    expect(de).toContain(", 0,30 m");
    expect(de).toContain("Kurse: EX1: Synthetisches Beispiel, 2026-12-18");
    expect(de).toContain("Erkennung: synthetisch @ 0,30");
    const fr = footerLines(facts, "fr").join("\n");
    expect(fr).toContain("Image synthétique (1");
    expect(fr).toContain("Cours: EX1: Exemple synthétique, 2026-12-18");
    for (const text of [de, fr]) expect(text).not.toMatch(/[Ss]ynthetic\b/);
    for (const locale of ["en", "de", "fr"] as const) {
      const { limitation } = JSON.parse(
        readFileSync(`src/renderer/src/locales/${locale}.json`, "utf8"),
      ) as { limitation: Record<string, string> };
      expect(
        Object.fromEntries(
          Object.entries(LIMITATION_TEXT).map(([k, v]) => [k, v[locale]]),
        ),
      ).toEqual({
        ...limitation,
        "synthetic-example": LIMITATION_TEXT["synthetic-example"][locale],
      });
    }
  });

  it("are refused while they would show counts from Esri images", async () => {
    const { window, sent } = windowWith(1);
    await expect(
      captureView(window, capture({ includePilotOnly: false })),
    ).rejects.toThrow(/^EXPORT_PILOT_ONLY/);
    expect(sent).toEqual([]);
  });

  it("show the marked card and leave the window as it was", async () => {
    mocks.savePath = join(testProfile, "view.png");
    const { window, sent, styles, isAttached } = windowWith(1);
    await expect(captureView(window, capture())).resolves.toEqual({
      ok: true,
      path: mocks.savePath,
    });
    const { width, height } = await sharp(mocks.savePath).metadata();
    expect(width).toBe(800);
    expect(height).toBeGreaterThan(300);
    expect(sent.at(-1)).toBe("Emulation.clearDeviceMetricsOverride");
    expect(styles.removeInsertedCSS).toHaveBeenCalledWith("css");
    expect(isAttached()).toBe(false);

    await expect(
      captureView(windowWith(1).window, capture({ mode: "clipboard" })),
    ).resolves.toEqual({ ok: true, path: null });
    expect(mocks.clipboard).toHaveBeenCalledTimes(1);
  });

  it("are not taken without one marked card, and clean up on failure", async () => {
    for (const cards of [0, 2])
      await expect(
        captureView(windowWith(cards).window, capture()),
      ).resolves.toEqual({ ok: false, path: null });
    const failing = windowWith(1, true);
    await expect(captureView(failing.window, capture())).rejects.toThrow(
      "no picture",
    );
    expect(failing.styles.removeInsertedCSS).toHaveBeenCalled();
    expect(failing.isAttached()).toBe(false);
  });
});
