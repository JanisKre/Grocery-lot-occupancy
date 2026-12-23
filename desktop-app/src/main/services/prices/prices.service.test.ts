import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testProfile } from "../profile.test-setup";

const mocks = vi.hoisted(() => ({
  key: "made-up-key" as string | null,
  provider: "eodhd" as "eodhd" | "twelvedata",
  allowed: true,
}));
vi.mock("electron", () => ({
  app: {
    getPath: () => testProfile,
    getAppPath: () => process.cwd(),
    getVersion: () => "9.9.9",
  },
}));
vi.mock("../core/settings.service", () => ({
  getPriceApiKey: () => mocks.key,
  priceProvider: () => (mocks.key ? mocks.provider : null),
}));
vi.mock("../core/policy.service", () => ({
  priceProviderAllowed: () => mocks.allowed,
}));

import type { PriceSeriesInfo } from "@shared/types";
import { readPrices } from "../../db/prices.repo";
import { addStudyEvent, listStudyEvents } from "../../db/study.repo";
import { priceJumps, readPriceFile } from "./price-file";
import {
  confirmPriceJump,
  fetchPrices,
  importPrices,
  previewPrices,
  priceStatus,
  removePrices,
  testPriceKey,
} from "./prices.service";

// Every price below is invented.

const TODAY = "2026-12-22";
const read = (content: string): ReturnType<typeof readPriceFile> =>
  readPriceFile(content, null, TODAY);
const codes = (content: string): string[] =>
  read(content).preview.problems.map((p) => p.code);

describe("reading a price file", () => {
  it("finds the columns, prefers the adjusted close and sorts by day", () => {
    const { preview, points } = read(
      "Date,Open,Close,Adj Close\n2024-01-03,1,11,10.5\n2024-01-02,1,10,9.5\n",
    );
    expect(preview).toMatchObject({
      columns: { date: "Date", close: "Close", adjusted: "Adj Close" },
      problems: [],
      days: 2,
      from: "2024-01-02",
      to: "2024-01-03",
      adjusted: true,
    });
    expect(points).toEqual([
      ["2024-01-02", 9.5],
      ["2024-01-03", 10.5],
    ]);
  });

  it("reads decimal commas, thousands separators and other date forms", () => {
    expect(read("Datum;Schluss\n02.01.2024;1.010,50\n").points).toEqual([
      ["2024-01-02", 1010.5],
    ]);
    expect(read('Date,Price\n"Jan 2, 2024","$1,010.50"\n').points).toEqual([
      ["2024-01-02", 1010.5],
    ]);
    // 13 can only be a day, so the file is month first.
    expect(
      read("Date,Close\n02/01/2024,10\n02/13/2024,11\n").points[0][0],
    ).toBe("2024-02-01");
  });

  it("refuses the whole file for one row that cannot be trusted", () => {
    const row = (line: string): string =>
      `Date,Close\n2024-01-02,10\n${line}\n`;
    expect(codes(row("2024-02-30,10"))).toEqual(["bad-date"]);
    expect(codes(row("2024-01-02,11"))).toEqual(["duplicate-date"]);
    expect(codes(row("2027-01-02,11"))).toEqual(["future-date"]);
    expect(codes(row("2024-01-03,abc"))).toEqual(["bad-price"]);
    expect(codes(row("2024-01-03,0"))).toEqual(["price-not-positive"]);
    expect(codes("Date,Close\n03/04/2024,10\n")).toEqual(["ambiguous-date"]);
    expect(codes("Date,Volume\n2024-01-02,10\n")).toEqual(["no-price-column"]);
    expect(codes("Date,Close\n")).toEqual(["no-rows"]);
    expect(codes("")).toEqual(["no-rows"]);
    expect(codes(" \n\n")).toEqual(["no-rows"]);
    expect(read(row("2024-01-03,abc")).points).toEqual([]);
  });

  it("names days with a jump a split would explain", () => {
    expect(
      priceJumps([
        ["2024-01-02", 100],
        ["2024-01-03", 101],
        ["2024-01-04", 50],
      ]),
    ).toEqual([{ day: "2024-01-04", percent: -50.5, confirmed: false }]);
  });
});

describe("a jump in the held-out period", () => {
  const load = (
    symbol: string,
    role: "chain" | "market",
    last = "2025-02-04",
  ): PriceSeriesInfo =>
    importPrices({
      symbol,
      role,
      content: `Date,Close\n2024-12-30,10\n2024-12-31,14\n2025-02-03,14\n${last},7\n`,
      fileName: "invented.csv",
      columns: { date: "Date", close: "Close", adjusted: null },
      adjusted: true,
    });
  const open = (ticker: string): void =>
    addStudyEvent({
      kind: "held-out-opened",
      at: "2026-12-22T10:00:00.000Z",
      tickers: [ticker],
      appVersion: "1",
    });
  const seen = (symbol: string): string[] =>
    priceStatus()
      .series.find((s) => s.symbol === symbol)!
      .jumps.map((j) => j.day);
  const confirm = (
    symbol: string,
    role: "chain" | "market",
    day: string,
  ): PriceSeriesInfo =>
    confirmPriceJump({ symbol, role, day, confirmed: true });

  it("is a number until the chain is opened, then a day and a size", () => {
    const text = "Date,Close\n2024-12-31,14\n2025-02-03,7\n2025-02-04,14\n";
    expect(read(text).preview).toMatchObject({ jumps: [], heldOutJumps: 2 });

    const before = load("TGT", "chain");
    expect(before.jumps.map((j) => j.day)).toEqual(["2024-12-31"]);
    expect(before.heldOutJumps).toBe(1);
    // Nothing tells the day with the jump from the day without.
    for (const day of ["2025-02-03", "2025-02-04"])
      expect(() => confirm("TGT", "chain", day)).toThrow(
        "NOT_FOUND: the held-out period of TGT is not opened.",
      );
    expect(listStudyEvents()).toEqual([]);

    open("TGT");
    const [series] = priceStatus().series;
    expect(series.heldOutJumps).toBeUndefined();
    expect(series.jumps[1]).toEqual({
      day: "2025-02-04",
      percent: -50,
      confirmed: false,
    });
    confirm("TGT", "chain", "2025-02-04");
    expect(listStudyEvents().at(-1)).toMatchObject({
      kind: "jump-confirmed",
      tickers: ["TGT"],
      jump: { role: "chain", day: "2025-02-04", percent: -50 },
    });
    removePrices("TGT", "chain");
  });

  it("of the market waits for every chain with prices", () => {
    load("SPY", "market");
    expect(seen("SPY")).toEqual(["2024-12-31"]);
    load("COST", "chain");
    load("WMT", "chain");
    open("COST");
    expect(seen("COST")).toHaveLength(2);
    expect(seen("SPY")).toEqual(["2024-12-31"]);
    expect(() => confirm("SPY", "market", "2025-02-04")).toThrow(/^NOT_FOUND/);
    open("WMT");
    expect(seen("SPY")).toEqual(["2024-12-31", "2025-02-04"]);
    removePrices("SPY", "market");
    removePrices("COST", "chain");
    removePrices("WMT", "chain");
  });
});

describe("storing imported prices", () => {
  const content = "Date,Close\n2024-01-02,10\n2024-01-03,11\n";
  const columns = { date: "Date", close: "Close", adjusted: null };

  it("keeps source, hash and what the user says about adjustment", () => {
    expect(
      previewPrices({ content, fileName: "kr.csv", columns: null }).days,
    ).toBe(2);
    const info = importPrices({
      symbol: "KR",
      role: "chain",
      content,
      fileName: "kr.csv",
      columns,
      adjusted: false,
    });
    expect(info).toMatchObject({
      symbol: "KR",
      source: "file",
      sourceName: "kr.csv",
      adjusted: false,
      days: 2,
    });
    expect(info.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(priceStatus().series).toEqual([info]);
    removePrices("KR", "chain");
    expect(priceStatus().series).toEqual([]);
  });

  it("asks for each jump and keeps the answer while the jump is the same", () => {
    const load = (closes: number[]): PriceSeriesInfo =>
      importPrices({
        symbol: "KR",
        role: "chain",
        content: `Date,Close\n${closes.map((c, i) => `2024-01-0${i + 2},${c}`).join("\n")}\n`,
        fileName: "kr.csv",
        columns,
        adjusted: true,
      });
    // Listed although the closes are said to be adjusted.
    expect(load([10, 14, 7]).jumps).toEqual([
      { day: "2024-01-03", percent: 40, confirmed: false },
      { day: "2024-01-04", percent: -50, confirmed: false },
    ]);
    const answer = { symbol: "KR", role: "chain" as const, confirmed: true };
    const before = listStudyEvents().length;
    confirmPriceJump({ ...answer, day: "2024-01-03" });
    const both = confirmPriceJump({ ...answer, day: "2024-01-04" });
    expect(both.jumps.every((j) => j.confirmed)).toBe(true);
    // The same answer again is no new decision.
    confirmPriceJump({ ...answer, day: "2024-01-04" });
    expect(priceStatus().series).toEqual([both]);
    expect([...readPrices().chains.get("KR")!.confirmedJumps!]).toEqual([
      "2024-01-03",
      "2024-01-04",
    ]);
    expect(() => confirmPriceJump({ ...answer, day: "2024-01-02" })).toThrow(
      /^NOT_FOUND/,
    );

    // The first jump has another size now, the second is the same.
    expect(load([10, 20, 10]).jumps.map((j) => j.confirmed)).toEqual([
      false,
      true,
    ]);
    const back = confirmPriceJump({
      ...answer,
      day: "2024-01-04",
      confirmed: false,
    });
    expect(back.jumps.some((j) => j.confirmed)).toBe(false);
    expect(
      listStudyEvents()
        .slice(before)
        .map(({ kind, tickers, jump }) => [kind, tickers[0], jump]),
    ).toEqual([
      [
        "jump-confirmed",
        "KR",
        { role: "chain", day: "2024-01-03", percent: 40 },
      ],
      [
        "jump-confirmed",
        "KR",
        { role: "chain", day: "2024-01-04", percent: -50 },
      ],
      [
        "jump-withdrawn",
        "KR",
        { role: "chain", day: "2024-01-04", percent: -50 },
      ],
    ]);
    removePrices("KR", "chain");
  });

  it("stores nothing of a file with a problem", () => {
    expect(() =>
      importPrices({
        symbol: "KR",
        role: "chain",
        content: "Date,Close\n2024-01-02,x\n",
        fileName: "kr.csv",
        columns,
        adjusted: false,
      }),
    ).toThrow("PRICE_FILE_INVALID: bad-price");
    expect(priceStatus().series).toEqual([]);
  });
});

describe("EODHD", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const answer = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    mocks.key = "made-up-key";
    mocks.allowed = true;
    mocks.provider = "eodhd";
  });
  afterEach(() => vi.unstubAllGlobals());

  it("stores the adjusted closes of a share", async () => {
    fetchMock.mockResolvedValueOnce(
      answer([
        { date: "2024-01-02", close: 20, adjusted_close: 10 },
        { date: "2024-01-03", close: 22, adjusted_close: 11 },
      ]),
    );
    const info = await fetchPrices("BRK.B", "chain");
    expect(info).toMatchObject({ source: "eodhd", adjusted: true, days: 2 });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe(
      "https://eodhd.com/api/eod/BRK-B.US",
    );
    expect(url.searchParams.get("api_token")).toBe("made-up-key");
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe("error");
    expect(readPrices().chains.get("BRK.B")?.closes).toHaveLength(2);
  });

  it.each([
    [401, "PRICE_KEY_REJECTED"],
    [403, "PRICE_KEY_REJECTED"],
    [402, "PRICE_LIMIT_REACHED"],
    [404, "PRICE_SYMBOL_UNKNOWN"],
    [500, "PRICE_UNAVAILABLE"],
  ])("names what a %i answer means", async (status, code) => {
    fetchMock.mockResolvedValue(answer({}, status));
    await expect(fetchPrices("KR", "chain")).rejects.toThrow(code);
  });

  it("never names the address, which holds the key", async () => {
    fetchMock.mockRejectedValue(
      new TypeError("fetch failed: https://eodhd.com/?api_token=made-up-key"),
    );
    const error = await fetchPrices("KR", "chain").catch((e: Error) => e);
    expect((error as Error).message).toBe(
      "PRICE_UNAVAILABLE: EODHD could not be reached.",
    );
  });

  it("refuses an answer with an unusable row or another shape", async () => {
    fetchMock.mockResolvedValueOnce(
      answer([{ date: "2024-01-02", adjusted_close: -1 }]),
    );
    await expect(fetchPrices("KR", "chain")).rejects.toThrow(
      "PRICE_UNAVAILABLE",
    );
    fetchMock.mockResolvedValueOnce(answer({ rows: [] }));
    await expect(fetchPrices("KR", "chain")).rejects.toThrow(
      "PRICE_UNAVAILABLE",
    );
  });

  it("asks nobody without a key or against the policy", async () => {
    mocks.key = null;
    await expect(fetchPrices("KR", "chain")).rejects.toThrow(
      "PRICE_KEY_MISSING",
    );
    await expect(testPriceKey()).resolves.toEqual({
      ok: false,
      code: "not-configured",
    });
    mocks.key = "made-up-key";
    mocks.allowed = false;
    await expect(fetchPrices("KR", "chain")).rejects.toThrow(
      "PRICE_BLOCKED_BY_POLICY",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tests a key without loading a price", async () => {
    fetchMock.mockResolvedValueOnce(answer({}));
    await expect(testPriceKey()).resolves.toEqual({ ok: true, code: "ok" });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/user?");
    fetchMock.mockResolvedValueOnce(answer({}, 401));
    await expect(testPriceKey()).resolves.toMatchObject({ code: "rejected" });
  });
});

describe("Twelve Data", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const answer = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });
  const series = (symbol: string, days: Record<string, string>): unknown => ({
    meta: { symbol, currency: "USD" },
    values: Object.entries(days).map(([datetime, close]) => ({
      datetime,
      close,
    })),
    status: "ok",
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    // Every test starts in a minute of its own. 15:00 in New York.
    vi.setSystemTime(new Date("2026-12-22T20:00:00Z"));
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    mocks.key = "made-up-key";
    mocks.allowed = true;
    mocks.provider = "twelvedata";
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Lets the pauses between requests pass. */
  async function settle<T>(work: Promise<T>): Promise<T> {
    const done = work.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    await vi.advanceTimersByTimeAsync(5 * 61_000);
    const result = await done;
    if ("error" in result) throw result.error;
    return result.value;
  }

  it("stores adjusted closes, without the day that is not over", async () => {
    fetchMock.mockResolvedValueOnce(
      answer(
        series("KR", {
          "2026-12-18": "60.10",
          "2026-12-21": "61.5",
          "2026-12-22": "70",
        }),
      ),
    );
    const info = await settle(fetchPrices("KR", "chain"));
    expect(info).toMatchObject({
      source: "twelvedata",
      adjusted: true,
      days: 2,
      to: "2026-12-21",
    });
    const [input, init] = fetchMock.mock.calls[0];
    const url = new URL(String(input));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      symbol: "KR",
      adjust: "all",
      country: "United States",
    });
    // The key is in a header, never in the address.
    expect(url.href).not.toContain("made-up-key");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "apikey made-up-key",
    );
    removePrices("KR", "chain");
  });

  it.each([
    [401, "bad key", "PRICE_KEY_REJECTED"],
    [404, "no symbol", "PRICE_SYMBOL_UNKNOWN"],
    [403, "another plan", "PRICE_SYMBOL_UNKNOWN"],
    [429, "out of credits for the day", "PRICE_LIMIT_REACHED"],
    [500, "broken", "PRICE_UNAVAILABLE"],
  ])("names what a refusal %i means", async (code, message, expected) => {
    // Refusals also come with the status 200.
    fetchMock.mockImplementation(async () =>
      answer({ status: "error", code, message }),
    );
    await expect(settle(fetchPrices("KR", "chain"))).rejects.toThrow(expected);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("refuses the prices of another firm", async () => {
    fetchMock.mockResolvedValueOnce(
      answer({
        ...(series("HOME", { "2024-01-02": "1" }) as object),
        meta: { symbol: "HOME", currency: "EUR" },
      }),
    );
    await expect(settle(fetchPrices("HOME", "chain"))).rejects.toThrow(
      "PRICE_SYMBOL_UNKNOWN",
    );
  });

  it("waits a minute when the key was used elsewhere", async () => {
    fetchMock
      .mockResolvedValueOnce(
        answer(
          { status: "error", code: 429, message: "for the current minute" },
          429,
        ),
      )
      .mockResolvedValueOnce(answer(series("KR", { "2024-01-02": "1" })));
    expect((await settle(fetchPrices("KR", "chain"))).days).toBe(1);
    removePrices("KR", "chain");
  });

  it("sends no more than 8 requests a minute", async () => {
    vi.setSystemTime(new Date("2026-12-22T21:00:00Z"));
    fetchMock.mockImplementation(async () =>
      answer(series("KR", { "2024-01-02": "1" })),
    );
    const all = Promise.all(
      Array.from({ length: 9 }, () => fetchPrices("KR", "chain")),
    );
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(8);
    await settle(all);
    expect(fetchMock).toHaveBeenCalledTimes(9);
    removePrices("KR", "chain");
  });

  it("tests a key without loading a price", async () => {
    fetchMock.mockResolvedValueOnce(answer({ current_usage: 0 }));
    await expect(settle(testPriceKey())).resolves.toEqual({
      ok: true,
      code: "ok",
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api_usage");
    fetchMock.mockResolvedValueOnce(answer({}, 401));
    await expect(settle(testPriceKey())).resolves.toMatchObject({
      code: "rejected",
    });
  });
});
