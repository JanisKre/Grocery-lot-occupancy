import { z } from "zod";
import { appError } from "@shared/errors";
import { fetchWithResilience, readTextLimited } from "../core/http.service";
import type { PricePoint } from "./price-file";

/**
 * Daily closes from EODHD (https://eodhd.com), with the user's own key.
 *
 * Chosen because its terms let a private user store the data
 * (https://eodhd.com/financial-apis/terms-conditions); redistribution is
 * not allowed, so exports carry returns and never prices. The key can only
 * be sent in the address, so requests never follow a redirect and no error
 * names the address.
 */

export const EODHD_NAME = "EODHD (eodhd.com)";
const API = "https://eodhd.com/api";
const MAX_BYTES = 20 * 1024 * 1024;

const RowsSchema = z.array(
  z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    adjusted_close: z.number(),
  }),
);

async function request(
  path: string,
  params: Record<string, string>,
  apiKey: string,
): Promise<Response> {
  const query = new URLSearchParams({
    ...params,
    fmt: "json",
    api_token: apiKey,
  });
  try {
    return await fetchWithResilience(
      `${API}/${path}?${query}`,
      { redirect: "error" },
      { timeoutMs: 30_000, retries: 1, retryStatuses: [502, 503, 504] },
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // Proxy sign-in and the host check have codes of their own.
    if (/^[A-Z_]+:/.test(reason)) throw error;
    throw appError("PRICE_UNAVAILABLE", "EODHD could not be reached.");
  }
}

/** The adjusted closes of a US share or fund, and the answer's text. */
export async function fetchEodhdCloses(
  symbol: string,
  apiKey: string,
): Promise<{ points: PricePoint[]; text: string }> {
  // Share classes have a dash there: BRK.B is BRK-B.US.
  const code = `${symbol.replace(/\./g, "-")}.US`;
  const res = await request(
    `eod/${encodeURIComponent(code)}`,
    { period: "d", order: "a" },
    apiKey,
  );
  if (res.status === 401)
    throw appError("PRICE_KEY_REJECTED", "EODHD does not know the key.");
  if (res.status === 403)
    throw appError(
      "PRICE_KEY_REJECTED",
      `the key's plan does not include ${code}.`,
    );
  if (res.status === 402 || res.status === 429)
    throw appError(
      "PRICE_LIMIT_REACHED",
      "the key's request limit is used up.",
    );
  if (res.status === 404)
    throw appError("PRICE_SYMBOL_UNKNOWN", `EODHD does not list ${code}.`);
  if (!res.ok)
    throw appError("PRICE_UNAVAILABLE", `EODHD answered ${res.status}.`);
  const text = await readTextLimited(res, MAX_BYTES);
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Reported below.
  }
  const rows = RowsSchema.safeParse(json);
  if (!rows.success)
    throw appError("PRICE_UNAVAILABLE", "EODHD sent an unexpected answer.");
  if (rows.data.length === 0)
    throw appError("PRICE_SYMBOL_UNKNOWN", `EODHD has no price for ${code}.`);
  return {
    points: rows.data.map((row) => [row.date, row.adjusted_close]),
    text,
  };
}

/** Asks for the key's account; no price is loaded. */
export async function testEodhdKey(
  apiKey: string,
): Promise<"ok" | "rejected" | "error"> {
  const res = await request("user", {}, apiKey);
  // The answer names the account's owner; only its status is used.
  await res.body?.cancel();
  if (res.ok) return "ok";
  return res.status === 401 || res.status === 403 ? "rejected" : "error";
}
