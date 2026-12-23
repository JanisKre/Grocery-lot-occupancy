import { createHash } from "node:crypto";
import { app } from "electron";
import type { StoredPrices } from "@shared/analysis/assemble";
import { appError, errorCode } from "@shared/errors";
import type { IpcRequest, PriceKeyTest } from "@shared/ipc-schema";
import {
  HELD_OUT_FROM,
  type PricePreview,
  type PriceProvider,
  type PriceRole,
  type PriceSeriesInfo,
  type PriceSource,
} from "@shared/types";
import { getDb } from "../../db/database";
import * as repo from "../../db/prices.repo";
import { addStudyEvent, tickersWith } from "../../db/study.repo";
import { priceProviderAllowed } from "../core/policy.service";
import { getPriceApiKey, priceProvider } from "../core/settings.service";
import { EODHD_NAME, fetchEodhdCloses, testEodhdKey } from "./eodhd";
import { priceJumps, readPriceFile, type PricePoint } from "./price-file";
import {
  fetchTwelveDataCloses,
  testTwelveDataKey,
  TWELVE_DATA_NAME,
} from "./twelvedata";

/** Share prices the user brings: a provider with a key, or a file. */

const PROVIDERS = {
  twelvedata: {
    name: TWELVE_DATA_NAME,
    fetchCloses: (symbol: string, key: string) =>
      fetchTwelveDataCloses(symbol, key),
    testKey: testTwelveDataKey,
  },
  eodhd: {
    name: EODHD_NAME,
    fetchCloses: fetchEodhdCloses,
    testKey: testEodhdKey,
  },
};

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * Whether the held-out jumps of a series may be seen: a chain's once its
 * held-out period is opened. The market series is part of every chain's
 * return, so its jumps wait until every chain with prices is opened.
 */
function isOpened({ symbol, role }: PriceSeriesInfo): boolean {
  const opened = tickersWith("held-out-opened");
  if (role === "chain") return opened.has(symbol);
  const chains = repo.listPriceSeries().filter((s) => s.role === "chain");
  return chains.length > 0 && chains.every((s) => opened.has(s.symbol));
}

/**
 * A series as it may leave this service. A jump in the held-out period is a
 * return of that period: until it is opened only the number is given.
 */
function visible(info: PriceSeriesInfo): PriceSeriesInfo {
  const heldOut = info.jumps.filter((jump) => jump.day >= HELD_OUT_FROM);
  if (heldOut.length === 0 || isOpened(info)) return info;
  const heldOutJumps = heldOut.filter((jump) => !jump.confirmed).length;
  return {
    ...info,
    jumps: info.jumps.filter((jump) => jump.day < HELD_OUT_FROM),
    ...(heldOutJumps > 0 && { heldOutJumps }),
  };
}

/** The stored series with their closes, for the analysis. */
export function readPrices(): ReturnType<typeof repo.readPrices> {
  const { chains, market } = repo.readPrices();
  const shown = (series: StoredPrices): StoredPrices => ({
    ...series,
    info: visible(series.info),
  });
  return {
    chains: new Map([...chains].map(([ticker, s]) => [ticker, shown(s)])),
    market: market && shown(market),
  };
}

export function priceStatus(): {
  series: PriceSeriesInfo[];
  provider: PriceProvider | null;
  providerAllowed: boolean;
} {
  return {
    series: repo.listPriceSeries().map(visible),
    provider: priceProvider(),
    providerAllowed: priceProviderAllowed(),
  };
}

export function previewPrices({
  content,
  columns,
}: IpcRequest["prices:preview"]): PricePreview {
  return readPriceFile(content, columns, today()).preview;
}

/** As it is stored, held-out jumps included. */
function storedSeries(
  symbol: string,
  role: PriceRole,
): PriceSeriesInfo | undefined {
  return repo
    .listPriceSeries()
    .find((s) => s.symbol === symbol && s.role === role);
}

function store(
  symbol: string,
  role: PriceRole,
  points: readonly PricePoint[],
  origin: {
    source: PriceSource;
    sourceName: string;
    text: string;
    adjusted: boolean;
  },
): PriceSeriesInfo {
  const info: PriceSeriesInfo = {
    symbol,
    role,
    source: origin.source,
    sourceName: origin.sourceName.slice(0, 300),
    retrievedAt: new Date().toISOString(),
    hash: createHash("sha256").update(origin.text).digest("hex"),
    adjusted: origin.adjusted,
    jumps: priceJumps(points, storedSeries(symbol, role)?.jumps),
    days: points.length,
    from: points[0][0],
    to: points[points.length - 1][0],
  };
  repo.savePriceSeries(info, points);
  return visible(info);
}

export function importPrices(
  request: IpcRequest["prices:import"],
): PriceSeriesInfo {
  const { symbol, role, content, fileName, columns, adjusted } = request;
  const { preview, points } = readPriceFile(content, columns, today());
  if (preview.problems.length > 0)
    throw appError(
      "PRICE_FILE_INVALID",
      preview.problems.map((p) => p.code).join(", "),
    );
  return store(symbol, role, points, {
    source: "file",
    sourceName: fileName,
    text: content,
    adjusted: preview.adjusted || adjusted,
  });
}

/** The provider and its key, if one may be asked at all. */
function providerInUse(): { provider: PriceProvider; key: string } {
  if (!priceProviderAllowed())
    throw appError(
      "PRICE_BLOCKED_BY_POLICY",
      "the administrator switched the price provider off.",
    );
  const provider = priceProvider();
  const key = provider && getPriceApiKey(provider);
  if (!provider || !key)
    throw appError("PRICE_KEY_MISSING", "no provider's key is stored.");
  return { provider, key };
}

export async function fetchPrices(
  symbol: string,
  role: PriceRole,
): Promise<PriceSeriesInfo> {
  const { provider, key } = providerInUse();
  const { name, fetchCloses } = PROVIDERS[provider];
  const { points, text } = await fetchCloses(symbol, key);
  const last = today();
  // The same rules as for a file: one odd row and nothing is stored.
  points.forEach(([day, close], i) => {
    if (close <= 0 || day > last || (i > 0 && day <= points[i - 1][0]))
      throw appError(
        "PRICE_UNAVAILABLE",
        `the row of ${day} from ${name} is not usable.`,
      );
  });
  return store(symbol, role, points, {
    source: provider,
    sourceName: name,
    text,
    adjusted: true,
  });
}

/**
 * Says that a jump was a real move of the price, or takes that back. It
 * decides whether a quarter has a return, so the study's record keeps it.
 */
export function confirmPriceJump({
  symbol,
  role,
  day,
  confirmed,
}: IpcRequest["prices:confirmJump"]): PriceSeriesInfo {
  const info = storedSeries(symbol, role);
  // The same answer whether the day has a jump or not.
  if (info && day >= HELD_OUT_FROM && !isOpened(info))
    throw appError(
      "NOT_FOUND",
      `the held-out period of ${symbol} is not opened.`,
    );
  const jump = info?.jumps.find((j) => j.day === day);
  if (!info || !jump)
    throw appError("NOT_FOUND", `${symbol} has no jump on ${day}.`);
  if (jump.confirmed === confirmed) return visible(info);
  const next = {
    ...info,
    jumps: info.jumps.map((j) => (j === jump ? { ...j, confirmed } : j)),
  };
  getDb().transaction(() => {
    repo.updatePriceInfo(next);
    addStudyEvent({
      kind: confirmed ? "jump-confirmed" : "jump-withdrawn",
      at: new Date().toISOString(),
      tickers: [symbol],
      appVersion: app.getVersion(),
      jump: { role, day, percent: jump.percent },
    });
  })();
  return visible(next);
}

export function removePrices(symbol: string, role: PriceRole): void {
  repo.deletePriceSeries(symbol, role);
}

export async function testPriceKey(): Promise<PriceKeyTest> {
  try {
    const { provider, key } = providerInUse();
    const code = await PROVIDERS[provider].testKey(key);
    return { ok: code === "ok", code };
  } catch (error) {
    const detail = (
      error instanceof Error ? error.message : String(error)
    ).slice(0, 300);
    const code = errorCode(error);
    if (code === "PRICE_KEY_MISSING")
      return { ok: false, code: "not-configured" };
    return {
      ok: false,
      code: code === "PRICE_UNAVAILABLE" ? "unreachable" : "error",
      detail,
    };
  }
}
