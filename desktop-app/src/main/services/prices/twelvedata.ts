import { z } from "zod";
import { appError } from "@shared/errors";
import { fetchWithResilience, readTextLimited } from "../core/http.service";
import type { PricePoint } from "./price-file";

/**
 * Daily closes from Twelve Data (twelvedata.com), with the user's
 * own key. A free key reaches back far enough for every image and includes
 * closes adjusted for splits and dividends. It is for the user's own use
 * (twelvedata.com/terms): exports carry returns and never prices.
 * The key goes in a header, so no address ever holds it.
 */

export const TWELVE_DATA_NAME = "Twelve Data (twelvedata.com)";
const API = "https://api.twelvedata.com";
const MAX_BYTES = 20 * 1024 * 1024;
/** One answer holds 5,000 days; 19 years of trading days stay below that. */
const YEARS = 19;
const MAX_ROWS = 5_000;

/** The free plan answers 8 requests a minute. */
const PER_MINUTE = 8;
const MINUTE_MS = 61_000;
const starts: number[] = [];

/** Waits until another request fits into the minute. */
async function turn(): Promise<void> {
  for (;;) {
    const now = Date.now();
    while (starts.length > 0 && starts[0] <= now - MINUTE_MS) starts.shift();
    if (starts.length < PER_MINUTE) {
      starts.push(now);
      return;
    }
    const wait = starts[0] + MINUTE_MS - now;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

const SeriesSchema = z.object({
  meta: z.object({ symbol: z.string(), currency: z.string() }),
  values: z
    .array(
      z.object({
        datetime: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        close: z.string().regex(/^\d+(\.\d+)?$/),
      }),
    )
    .max(MAX_ROWS),
});
/** A refusal; it can also come with the status 200. */
const RefusalSchema = z.object({
  status: z.literal("error"),
  code: z.number(),
  message: z.string(),
});

async function request(
  path: string,
  params: Record<string, string>,
  apiKey: string,
): Promise<Response> {
  await turn();
  try {
    return await fetchWithResilience(
      `${API}/${path}?${new URLSearchParams(params)}`,
      { redirect: "error", headers: { Authorization: `apikey ${apiKey}` } },
      { timeoutMs: 30_000, retries: 1, retryStatuses: [502, 503, 504] },
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // Proxy sign-in and the host check have codes of their own.
    if (/^[A-Z_]+:/.test(reason)) throw error;
    throw appError("PRICE_UNAVAILABLE", "Twelve Data could not be reached.");
  }
}

async function readJson(
  res: Response,
): Promise<{ text: string; json: unknown }> {
  const text = await readTextLimited(res, MAX_BYTES);
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

/** The day in New York, whose close is not final before the evening. */
const newYorkDay = (): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(
    new Date(),
  );

/** The adjusted closes of a US share or fund, and the answer's text. */
export async function fetchTwelveDataCloses(
  symbol: string,
  apiKey: string,
  retried = false,
): Promise<{ points: PricePoint[]; text: string }> {
  const today = newYorkDay();
  const res = await request(
    "time_series",
    {
      symbol,
      interval: "1day",
      // A ticker no longer used in the US may be another firm's elsewhere.
      country: "United States",
      adjust: "all",
      order: "ASC",
      outputsize: String(MAX_ROWS),
      start_date: `${Number(today.slice(0, 4)) - YEARS}-01-01`,
    },
    apiKey,
  );
  const { text, json } = await readJson(res);
  const refusal = RefusalSchema.safeParse(json);
  const code = refusal.success ? refusal.data.code : res.ok ? 200 : res.status;
  if (code === 401)
    throw appError("PRICE_KEY_REJECTED", "Twelve Data does not know the key.");
  if (code === 429) {
    // The key was also used elsewhere this minute; the day's limit is final.
    if (!retried && refusal.success && /minute/i.test(refusal.data.message)) {
      await new Promise((resolve) => setTimeout(resolve, MINUTE_MS));
      return fetchTwelveDataCloses(symbol, apiKey, true);
    }
    throw appError(
      "PRICE_LIMIT_REACHED",
      "the key's request limit is used up.",
    );
  }
  // 403: listed, but not in the key's plan.
  if (code === 400 || code === 403 || code === 404)
    throw appError(
      "PRICE_SYMBOL_UNKNOWN",
      `Twelve Data has no US prices for ${symbol}.`,
    );
  if (code !== 200)
    throw appError("PRICE_UNAVAILABLE", `Twelve Data answered ${code}.`);
  const series = SeriesSchema.safeParse(json);
  if (!series.success)
    throw appError(
      "PRICE_UNAVAILABLE",
      "Twelve Data sent an unexpected answer.",
    );
  const { meta, values } = series.data;
  const points = values
    .filter((row) => row.datetime < today)
    .map((row): PricePoint => [row.datetime, Number(row.close)]);
  if (meta.symbol !== symbol || meta.currency !== "USD" || points.length === 0)
    throw appError(
      "PRICE_SYMBOL_UNKNOWN",
      `Twelve Data has no US prices for ${symbol}.`,
    );
  return { points, text };
}

/** Asks how much of the key's limit is used; no price is loaded. */
export async function testTwelveDataKey(
  apiKey: string,
): Promise<"ok" | "rejected" | "error"> {
  const res = await request("api_usage", {}, apiKey);
  const { json } = await readJson(res);
  const refusal = RefusalSchema.safeParse(json);
  const code = refusal.success ? refusal.data.code : res.status;
  if (code === 200) return "ok";
  return code === 401 || code === 403 ? "rejected" : "error";
}
