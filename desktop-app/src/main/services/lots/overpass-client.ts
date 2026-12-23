import { appError } from "@shared/errors";
import { untilAborted } from "../core/abort";
import { fetchWithResilience, readJsonLimited } from "../core/http.service";
import { createCircuitBreaker } from "./circuit-breaker";

/**
 * Overpass client: one bounded attempt per server, then the next one.
 *
 * GET is the primary transport (`?data=`): back to back against the main
 * server, POST answered 504 where GET answered 200. POST is only used for
 * queries too long for a URL. The public servers are often overloaded, so
 * the mirrors are the retry strategy: asking another server is worth more
 * than asking the same one again. The list is walked twice.
 *
 * A mirror must serve the whole planet. One limited to a region answers 200
 * with no elements elsewhere, which would be stored as "nothing is mapped
 * here".
 */
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/**
 * The user's own Overpass server (settings), validated by
 * `validateOverpassUrl` before it gets here. It is asked first; the public
 * mirrors stay as the fallback.
 */
let customEndpoint: string | null = null;

export function configureCustomOverpass(url: string | null | undefined): void {
  customEndpoint = url ? url : null;
}

function endpoints(): string[] {
  return customEndpoint
    ? [customEndpoint, ...OVERPASS_ENDPOINTS]
    : OVERPASS_ENDPOINTS;
}

/**
 * Longest query we will put in a URL. Overpass accepts far more, but beyond
 * this the request falls back to POST rather than risking a proxy truncating
 * it silently.
 */
const MAX_GET_QUERY_CHARS = 6_000;

/**
 * Per-attempt budget. Generous enough for a query over a few hundred
 * metres (~20 s observed) without letting one stalled mirror dominate the run.
 */
const ATTEMPT_TIMEOUT_MS = 30_000;
/** Walk the mirror list twice: a mirror that 504s may serve the next request. */
const MIRROR_PASSES = 2;

const breaker = createCircuitBreaker({ failThreshold: 3, openMs: 60_000 });

/** Fallback pause when a mirror rate-limits us without saying for how long. */
export const DEFAULT_RATE_LIMIT_PAUSE_MS = 10 * 60_000;
/** Never trust an absurd Retry-After into silencing a mirror for hours. */
const MAX_RATE_LIMIT_PAUSE_MS = 30 * 60_000;

/**
 * How long to stand down after a 429, honouring `Retry-After` when the server
 * sends one (either as seconds or as an HTTP date).
 */
export function rateLimitPauseMs(
  retryAfter: string | null,
  now: number = Date.now(),
): number {
  if (retryAfter) {
    const seconds = Number.parseInt(retryAfter, 10);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1_000, MAX_RATE_LIMIT_PAUSE_MS);
    }
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date) && date > now) {
      return Math.min(date - now, MAX_RATE_LIMIT_PAUSE_MS);
    }
  }
  return DEFAULT_RATE_LIMIT_PAUSE_MS;
}

/** Test seam. */
export function resetOverpassCircuits(): void {
  breaker.reset();
}

/** Below this much remaining budget another mirror attempt is not worth starting. */
const MIN_ATTEMPT_MS = 2_000;

export interface FetchOverpassOptions {
  /**
   * Overall time budget across every server and pass. Without one, a run of
   * stalled servers costs up to 4 × 2 × `ATTEMPT_TIMEOUT_MS`.
   */
  budgetMs?: number;
  /** Longest one server may take, less than `ATTEMPT_TIMEOUT_MS`. */
  attemptMs?: number;
  /** Ends the walk when the user cancels. */
  signal?: AbortSignal;
}

/** Far above a store list or a neighbourhood; a server cannot send more. */
const OVERPASS_MAX_BYTES = 64 * 1024 * 1024;

/**
 * Reads the JSON body within `timeoutMs`. `fetchWithResilience` bounds the
 * request only until the headers arrive; Overpass often sends those at once
 * and then streams the result slowly, or stalls mid-body.
 */

async function readJsonWithin<T>(
  res: Response,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void res.body?.cancel().catch(() => undefined);
      reject(new Error("Overpass response body timed out"));
    }, timeoutMs);
  });
  try {
    const body = Promise.race([
      readJsonLimited(res, OVERPASS_MAX_BYTES) as Promise<T>,
      timeout,
    ]);
    return await (signal ? untilAborted(body, signal) : body);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks the servers in turn. Throws OSM_UNAVAILABLE with each server's last
 * failure when none answers: "could not ask" is not "nothing is mapped", and
 * must not be cached.
 */
export async function fetchOverpass<T>(
  query: string,
  options: FetchOverpassOptions = {},
): Promise<{ elements: T[] }> {
  const failures = new Map<string, string>();
  const failed = (url: string, why: string, pauseMs?: number): void => {
    failures.set(new URL(url).hostname, why);
    breaker.recordFailure(url, pauseMs);
  };
  const useGet = query.length <= MAX_GET_QUERY_CHARS;
  const deadline =
    options.budgetMs != null ? Date.now() + options.budgetMs : Infinity;

  for (let pass = 0; pass < MIRROR_PASSES; pass += 1) {
    for (const url of endpoints()) {
      if (breaker.isOpen(url)) {
        const host = new URL(url).hostname;
        if (!failures.has(host)) failures.set(host, "paused after failures");
        continue;
      }
      const remainingMs = deadline - Date.now();
      if (remainingMs < MIN_ATTEMPT_MS) throw unavailable(failures);
      const attemptStart = Date.now();
      const attemptTimeoutMs = Math.min(
        options.attemptMs ?? ATTEMPT_TIMEOUT_MS,
        remainingMs,
      );
      try {
        const res = await fetchWithResilience(
          useGet ? `${url}?${new URLSearchParams({ data: query })}` : url,
          useGet
            ? { method: "GET", signal: options.signal }
            : {
                method: "POST",
                signal: options.signal,
                headers: { "Content-Type": "text/plain" },
                body: query,
              },
          // One attempt per mirror; the mirror list provides the redundancy.
          { retries: 0, timeoutMs: attemptTimeoutMs },
        );
        if (res.status === 429) {
          // The public instances rate-limit by IP. Retrying in 250 ms — which
          // is what a generic retry policy does — burns the remaining quota and
          // makes the block last longer. Stand this mirror down and move on.
          const pauseMs = rateLimitPauseMs(res.headers.get("retry-after"));
          failed(url, "too many requests (429)", pauseMs);
          continue;
        }
        if (!res.ok) {
          failed(url, `HTTP ${res.status}`);
          continue;
        }
        // The body shares the attempt's budget with the headers.
        const data = await readJsonWithin<{ elements: T[]; remark?: string }>(
          res,
          Math.max(0, attemptTimeoutMs - (Date.now() - attemptStart)),
          options.signal,
        );
        // An overloaded server also says so with status 200: as a remark in
        // an answer without elements, or as a web page.
        if (data.remark && /error/i.test(data.remark))
          throw new Error(data.remark.slice(0, 200));
        if (!Array.isArray(data.elements))
          throw new Error("the answer holds no elements");
        breaker.recordSuccess(url);
        return data;
      } catch (error) {
        // A cancelled request says nothing about the server.
        options.signal?.throwIfAborted();
        failed(
          url,
          error instanceof SyntaxError
            ? "answered with an error page"
            : error instanceof Error
              ? error.message
              : String(error),
        );
      }
    }
  }

  // Every mirror failed or is standing down. Clearing the breaker to try
  // again here would hammer a service that has told us to stop.
  throw unavailable(failures);
}

function unavailable(failures: ReadonlyMap<string, string>): Error {
  const each = [...failures].map(([host, why]) => `${host}: ${why}`).join("; ");
  console.warn(`OpenStreetMap lookup failed: ${each}`);
  return appError("OSM_UNAVAILABLE", `no server answered (${each}).`);
}
