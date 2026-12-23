/**
 * Bounded HTTP access for external providers.
 *
 * All requests made by the main process get a timeout. Idempotent requests
 * are retried for transient network/server failures; mutations and streaming
 * requests opt out by default so they are never duplicated accidentally.
 */

import { EGRESS_BLOCKED, isBuiltInEgressUrl } from "@shared/egress-hosts";
import { PROXY_AUTH_MISSING } from "@shared/proxy-auth";
import { untilAborted } from "./abort";
import { refusedEgressHost } from "./egress";

export interface HttpRequestOptions {
  /** Time until the response headers arrive. */
  timeoutMs?: number;
  /**
   * Longest pause between two chunks of the response body once the headers
   * are in: the header timeout no longer applies to a server that sends
   * headers and then stalls. 0 turns it off. Default: the larger of 60 s and `timeoutMs`.
   */
  bodyIdleTimeoutMs?: number;
  retries?: number;
  /**
   * False: a request that ran into `timeoutMs`, or into the network
   * stack's own timeout while connecting, is not sent again, while quick
   * failures (a refused connection, a 502) still are. For services
   * where a missing answer means "down or overloaded" and each further
   * attempt costs the caller the whole timeout again. Default: true.
   */
  retryTimeouts?: boolean;
  backoffMs?: number;
  retryStatuses?: readonly number[];
}

export class HttpRequestError extends Error {
  readonly status?: number;
  readonly timedOut: boolean;

  constructor(
    message: string,
    options: { status?: number; timedOut?: boolean } = {},
  ) {
    super(message);
    this.name = "HttpRequestError";
    this.status = options.status;
    this.timedOut = options.timedOut ?? false;
  }
}

/**
 * A proxy asked for a sign-in and did not get one: the user cancelled the
 * prompt, did not answer in time, the policy switched the prompt off, or
 * the proxy turned the credentials down. Never retried (each retry would
 * ask again); the message starts with `PROXY_AUTH_MISSING`, which the
 * window translates (`errorReason` in renderer/lib/notify.ts).
 */
export class ProxyAuthError extends HttpRequestError {
  /** The host the request was for (not the proxy). */
  readonly host: string;

  constructor(host: string, detail: string) {
    super(
      `${PROXY_AUTH_MISSING}: the proxy asked for a sign-in for ${host} (${detail}).`,
      { status: 407 },
    );
    this.name = "ProxyAuthError";
    this.host = host;
  }
}

/**
 * The request's host is neither this computer, nor a service built into
 * the app, nor an address from the settings or the managed policy
 * (`@shared/egress-hosts`). Nothing was sent, and nothing is retried. The
 * message starts with `EGRESS_BLOCKED`, which the window translates
 * (`errorReason` in renderer/lib/notify.ts).
 */
export class EgressBlockedError extends HttpRequestError {
  readonly host: string;

  constructor(host: string) {
    super(
      `${EGRESS_BLOCKED}: ${host} is not a service of this app or an address from the settings.`,
    );
    this.name = "EgressBlockedError";
    this.host = host;
  }
}

/** What a transport may ask of the request that calls it. */
export interface HttpTransportHooks {
  /**
   * Stops the request's header time-out until the returned function is
   * called; the time-out then starts over. For a request that waits on
   * the user (a proxy credential prompt), not on the network.
   */
  holdTimeout: () => () => void;
}

/** The function that actually sends a request (see `setHttpTransport`). */
export type HttpTransport = (
  input: RequestInfo | URL,
  init: RequestInit,
  hooks?: HttpTransportHooks,
) => Promise<Response>;

// Node's fetch until the process installs Electron's network stack. Looked up
// on every call so tests can spy on `globalThis.fetch`.
const nodeFetchTransport: HttpTransport = (input, init) =>
  globalThis.fetch(input, init);
let transport: HttpTransport = nodeFetchTransport;

/**
 * Routes every request of this process through `next`. The main process and
 * the utility processes install Electron's `net.fetch` at start-up: unlike
 * Node's fetch it uses Chromium's network stack, so the system proxy
 * settings (PAC, WPAD, authenticating proxies) and the operating system's
 * certificate store, including a company's TLS-inspection root, apply.
 */
export function setHttpTransport(next: HttpTransport | null): void {
  transport = next ?? nodeFetchTransport;
}

/**
 * Adapts Electron's `net.fetch` to `HttpTransport`. Requests never carry
 * the session's cookies, as with Node's fetch: map tiles loaded by the
 * renderer must not turn into tracking state on API calls. Unlike Node's
 * fetch, `net.fetch` also reads `file:` URLs, so anything but HTTP(S) is
 * refused here: a configured provider URL must never become a file read.
 */
export function electronNetTransport(
  netFetch: (input: string | Request, init?: RequestInit) => Promise<Response>,
): HttpTransport {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const protocol = new URL(url).protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      throw new HttpRequestError(`Unsupported URL scheme: ${protocol}`);
    }
    return netFetch(input instanceof URL ? input.toString() : input, {
      ...init,
      credentials: "omit",
    });
  };
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_BODY_IDLE_MS = 60_000;
/** Longest Retry-After the app waits for before a retry. */
const MAX_RETRY_AFTER_MS = 60_000;

/**
 * User-Agent of every request: public services (Nominatim, Overpass) ask
 * clients to identify themselves. Set once at start
 * with the app version; requests that set their own keep it.
 */
let userAgent = "GroceryLotOccupancy";
export function setUserAgent(next: string): void {
  userAgent = next;
}
export function currentUserAgent(): string {
  return userAgent;
}
const DEFAULT_RETRIES = 2;
const DEFAULT_BACKOFF_MS = 250;
const DEFAULT_RETRY_STATUSES = [408, 425, 429, 500, 502, 503, 504];

interface HostPolicy {
  /** Minimum gap between request starts. */
  minIntervalMs?: number;
  /** Maximum requests in flight at once. */
  maxConcurrent?: number;
}

/**
 * Fair-use limits of shared public services. A job over a watchlist
 * asks for many stores; without a shared gate those requests would add up
 * past the providers' usage policies and get the app rate-limited.
 */
const HOST_POLICIES: Record<string, HostPolicy> = {
  // Nominatim usage policy: an absolute maximum of 1 request per second.
  "nominatim.openstreetmap.org": { minIntervalMs: 1_100, maxConcurrent: 1 },
  // Public Overpass instances grant about two concurrent slots per client.
  "overpass-api.de": { maxConcurrent: 2 },
  "lz4.overpass-api.de": { maxConcurrent: 2 },
  "overpass.kumi.systems": { maxConcurrent: 2 },
  "overpass.private.coffee": { maxConcurrent: 2 },
  // The Foundation's vector tiles run on donated servers.
  "vector.openstreetmap.org": { maxConcurrent: 2 },
  // Photon's public instance asks for moderate use; search sends a query per
  // pause in typing.
  "photon.komoot.io": { maxConcurrent: 2 },
  // Esri World Imagery Wayback: tiles (incl. tilemap) and per-version
  // metadata. A capture already caps itself at TILE_FETCH_CONCURRENCY; this
  // keeps parallel captures from stacking up on the archive.
  "wayback.maptiles.arcgis.com": { maxConcurrent: 10 },
  "metadata.maptiles.arcgis.com": { maxConcurrent: 8 },
  // The price providers limit requests per minute and day.
  "api.twelvedata.com": { maxConcurrent: 1 },
  "eodhd.com": { maxConcurrent: 1 },
};

class HostGate {
  private active = 0;
  private nextStartAt = 0;

  constructor(private readonly policy: HostPolicy) {}

  /** A service with a fixed request rate (Nominatim), which bans on abuse. */
  get paced(): boolean {
    return (this.policy.minIntervalMs ?? 0) > 0;
  }

  /**
   * After a 429 or 403 from a rate-limited service: no request starts
   * before `ms` have passed (Nominatim blocks clients that keep going).
   */
  coolDown(ms: number): void {
    this.nextStartAt = Math.max(this.nextStartAt, Date.now() + ms);
  }
  private readonly waiting: Array<() => void> = [];

  /** Resolves with a release function once a slot is free and paced. */
  async acquire(signal?: AbortSignal): Promise<() => void> {
    const max = this.policy.maxConcurrent ?? Number.POSITIVE_INFINITY;
    if (this.active < max) this.active++;
    // A released slot is handed over directly, so `active` stays counted.
    else await this.turn(signal);

    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    };
    const interval = this.policy.minIntervalMs ?? 0;
    const now = Date.now();
    const startAt = Math.max(now, this.nextStartAt);
    if (interval > 0) this.nextStartAt = startAt + interval;
    try {
      if (startAt > now) await delay(startAt - now, signal);
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  /** Waits in line; a cancelled request leaves it. */
  private async turn(signal?: AbortSignal): Promise<void> {
    let take: () => void = () => undefined;
    const slot = new Promise<void>((resolve) => (take = resolve));
    this.waiting.push(take);
    try {
      await (signal ? untilAborted(slot, signal) : slot);
    } catch (error) {
      const place = this.waiting.indexOf(take);
      if (place >= 0) this.waiting.splice(place, 1);
      // The slot was handed over in the same moment: pass it on.
      else if (this.waiting.length > 0) this.waiting.shift()!();
      else this.active--;
      throw error;
    }
  }
}

const hostGates = new Map<string, HostGate>();

function requestUrl(input: RequestInfo | URL): string {
  return input instanceof Request ? input.url : String(input);
}

function hostGateFor(input: RequestInfo | URL): HostGate | null {
  let host: string;
  try {
    host = new URL(requestUrl(input)).hostname;
  } catch {
    return null;
  }
  const policy = HOST_POLICIES[host];
  if (!policy) return null;
  let gate = hostGates.get(host);
  if (!gate) {
    gate = new HostGate(policy);
    hostGates.set(host, gate);
  }
  return gate;
}

/**
 * True for a request that got no answer in time: the timeout of this module
 * or the transport's own (Node's fetch gives up connecting after 10 s with
 * `UND_ERR_CONNECT_TIMEOUT`, Chromium reports `net::ERR_CONNECTION_TIMED_OUT`
 * or `net::ERR_TIMED_OUT`).
 */
function ranOutOfTime(error: unknown): boolean {
  if (error instanceof HttpRequestError) return error.timedOut;
  if (!(error instanceof Error)) return false;
  const cause: unknown = error.cause;
  const code =
    typeof cause === "object" && cause !== null && "code" in cause
      ? String(cause.code)
      : "";
  return /UND_ERR_(CONNECT|HEADERS)_TIMEOUT|ETIMEDOUT|ERR_(CONNECTION_)?TIMED_OUT/.test(
    `${code} ${error.message}`,
  );
}

export async function fetchWithResilience(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: HttpRequestOptions = {},
): Promise<Response> {
  init.signal?.throwIfAborted();
  // The one place every request passes: no caller can skip the host check.
  const refused = refusedEgressHost(requestUrl(input));
  if (refused !== null) throw new EgressBlockedError(refused);
  const method = (init.method ?? "GET").toUpperCase();
  const isIdempotent = ["GET", "HEAD", "OPTIONS"].includes(method);
  const retries = options.retries ?? (isIdempotent ? DEFAULT_RETRIES : 0);
  const retryStatuses = new Set(
    options.retryStatuses ?? DEFAULT_RETRY_STATUSES,
  );
  let lastError: unknown;

  const gate = hostGateFor(input);

  for (let attempt = 0; attempt <= retries; attempt++) {
    const release = gate ? await gate.acquire(init.signal ?? undefined) : null;
    let retryAfterMs = 0;
    try {
      init.signal?.throwIfAborted();
      const response = await fetchOnce(
        input,
        withUserAgent(withRedirectPolicy(init, requestUrl(input))),
        options.timeoutMs,
        options.bodyIdleTimeoutMs,
      );
      release?.();
      if (response.status === 429 || response.status === 503) {
        retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
      }
      // A rate-limited shared service: pause every caller, not only this
      // one, and do not hammer it with immediate retries.
      if (gate?.paced && (response.status === 429 || response.status === 403)) {
        gate.coolDown(Math.max(retryAfterMs, RATE_LIMIT_COOLDOWN_MS));
      }
      if (
        !retryStatuses.has(response.status) ||
        attempt === retries ||
        retryAfterMs > MAX_RETRY_AFTER_MS
      ) {
        return response;
      }
      lastError = new HttpRequestError(
        `HTTP request failed (${response.status})`,
        { status: response.status },
      );
    } catch (error) {
      release?.();
      if (isAbortFromCaller(error, init.signal ?? undefined)) throw error;
      // Sending it again would only ask the user again.
      if (error instanceof ProxyAuthError) throw error;
      lastError = error;
      if (attempt === retries) throw error;
      if (options.retryTimeouts === false && ranOutOfTime(error)) throw error;
    }
    await delay(
      Math.max(
        retryAfterMs,
        (options.backoffMs ?? DEFAULT_BACKOFF_MS) * 2 ** attempt,
      ),
      init.signal ?? undefined,
    );
  }

  throw lastError instanceof Error
    ? lastError
    : new HttpRequestError("HTTP request failed");
}

/**
 * The body of `response`, read up to `maxBytes`. A larger body (declared
 * or actually sent) ends the request with an error instead of filling the
 * memory: `res.text()` and `res.arrayBuffer()` read everything a server
 * chooses to send before any check can run.
 */
export async function readBodyLimited(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpRequestError(`Response too large (over ${maxBytes} bytes)`);
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new HttpRequestError(`Response too large (over ${maxBytes} bytes)`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** `readBodyLimited` as UTF-8 text. */
export async function readTextLimited(
  response: Response,
  maxBytes: number,
): Promise<string> {
  return (await readBodyLimited(response, maxBytes)).toString("utf8");
}

/** `readBodyLimited` parsed as JSON; a body that is not JSON throws. */
export async function readJsonLimited(
  response: Response,
  maxBytes: number,
): Promise<unknown> {
  return JSON.parse(await readTextLimited(response, maxBytes)) as unknown;
}

/** Room for a provider's error answer; the message keeps the first part. */
const ERROR_BODY_MAX_BYTES = 64 * 1024;
const ERROR_TEXT_MAX_CHARS = 2_000;

/**
 * The text of an error answer for a message: read with a limit and cut
 * short, so a server cannot fill the memory or the log with it.
 */
export async function readErrorText(response: Response): Promise<string> {
  try {
    const text = await readTextLimited(response, ERROR_BODY_MAX_BYTES);
    return text.length > ERROR_TEXT_MAX_CHARS
      ? `${text.slice(0, ERROR_TEXT_MAX_CHARS)}…`
      : text;
  } catch {
    return "(answer too large to show)";
  }
}

/**
 * Longest line a streamed answer (SSE, NDJSON) may hold back before its
 * line break: a server that never sends one would otherwise grow the
 * buffer without end.
 */
export const STREAM_LINE_MAX_CHARS = 1024 * 1024;

/** Throws when a streamed line outgrows `STREAM_LINE_MAX_CHARS`. */
export function assertStreamLineSize(pending: string): void {
  if (pending.length > STREAM_LINE_MAX_CHARS)
    throw new HttpRequestError("Streamed line too long");
}

/** Headers that carry a credential: such a request never follows a redirect. */
const CREDENTIAL_HEADERS = [
  "authorization",
  "x-api-key",
  "x-goog-api-key",
  "api-key",
  "proxy-authorization",
];

function headerNames(headers: RequestInit["headers"]): string[] {
  if (!headers) return [];
  if (headers instanceof Headers) return [...headers.keys()];
  if (Array.isArray(headers))
    return headers.map(([name]) => name.toLowerCase());
  return Object.keys(headers).map((name) => name.toLowerCase());
}

/**
 * Two kinds of request refuse redirects unless the caller chose otherwise.
 *
 * One with a key or token: a redirect to another host would hand that host
 * the key (Chromium keeps custom headers such as `x-api-key` across hosts).
 *
 * One to a server that is not built into the app (the user's own AI
 * endpoint, Overpass or tile server, the policy's geocoders, a local
 * model server): the host check above covers the first address only, so
 * such a server could otherwise send the main process on to this computer,
 * a link-local address or an intranet host, with the request body of a
 * 307. Only the built-in services (release assets, model files) need
 * redirects.
 */
function withRedirectPolicy(init: RequestInit, url: string): RequestInit {
  if (init.redirect !== undefined) return init;
  const names = headerNames(init.headers);
  return names.some((name) => CREDENTIAL_HEADERS.includes(name)) ||
    !isBuiltInEgressUrl(url)
    ? { ...init, redirect: "error" }
    : init;
}

/** Pause for a host that answered 429/403 (when it sends no Retry-After). */
const RATE_LIMIT_COOLDOWN_MS = 30_000;

/** Retry-After in milliseconds (seconds or an HTTP date); 0 when absent. */
export function parseRetryAfter(value: string | null): number {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? 0 : Math.max(0, at - Date.now());
}

/** Adds the app's User-Agent unless the request sets one; keeps the headers' shape. */
function withUserAgent(init: RequestInit): RequestInit {
  const given = init.headers;
  if (given instanceof Headers) {
    if (given.has("user-agent")) return init;
    const headers = new Headers(given);
    headers.set("User-Agent", userAgent);
    return { ...init, headers };
  }
  if (Array.isArray(given)) {
    return given.some(([name]) => name.toLowerCase() === "user-agent")
      ? init
      : { ...init, headers: [...given, ["User-Agent", userAgent]] };
  }
  const record = (given ?? {}) as Record<string, string>;
  return Object.keys(record).some((name) => name.toLowerCase() === "user-agent")
    ? init
    : { ...init, headers: { ...record, "User-Agent": userAgent } };
}

/**
 * The response with a body that aborts the request when the server sends
 * no chunk for `idleMs` while one is awaited, so a stalled server ends in
 * an error instead of a hang.
 */
function withBodyIdleTimeout(
  response: Response,
  controller: AbortController,
  idleMs: number,
): Response {
  if (!response.body || idleMs <= 0) return response;
  const reader = response.body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stalled = false;
  const stalledError = (): HttpRequestError =>
    new HttpRequestError("HTTP response stalled", { timedOut: true });
  const arm = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      controller.abort();
      // Ends a pending read even where the abort does not reach the body.
      void reader.cancel(stalledError()).catch(() => undefined);
    }, idleMs);
    (timer as { unref?: () => void }).unref?.();
  };
  // The clock runs only while a read waits on the server, so a slow
  // consumer (parsing, writing to disk) never counts as a stalled server.
  const body = new ReadableStream<Uint8Array>({
    async pull(stream) {
      try {
        arm();
        const { done, value } = await reader.read();
        clearTimeout(timer);
        if (stalled) {
          stream.error(stalledError());
          return;
        }
        if (done) {
          stream.close();
          return;
        }
        stream.enqueue(value);
      } catch (error) {
        clearTimeout(timer);
        stream.error(stalled ? stalledError() : error);
      }
    },
    cancel(reason) {
      clearTimeout(timer);
      return reader.cancel(reason);
    },
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * The time-out until a request's response headers arrive. It can be held
 * while the request waits on the user rather than on the network (a proxy
 * credential prompt): by the request itself (`HttpTransportHooks`) or for
 * every request of the process (`holdHeaderTimeouts`). Each hold ends with
 * its release; after the last one the full time-out starts over.
 */
class HeaderTimeout {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private holds = 0;
  private done = false;

  constructor(
    private readonly ms: number,
    private readonly onTimeout: () => void,
  ) {
    activeHeaderTimeouts.add(this);
    this.refresh();
  }

  hold(): () => void {
    if (this.done) return () => undefined;
    this.holds++;
    this.refresh();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds--;
      this.refresh();
    };
  }

  /** Stops or starts the clock after a hold changed; a restart is in full. */
  refresh(): void {
    if (this.done) return;
    if (this.holds > 0 || globalHolds > 0) {
      clearTimeout(this.timer);
      this.timer = undefined;
    } else if (this.timer === undefined) {
      this.timer = setTimeout(() => {
        this.stop();
        this.onTimeout();
      }, this.ms);
    }
  }

  stop(): void {
    this.done = true;
    clearTimeout(this.timer);
    activeHeaderTimeouts.delete(this);
  }
}

const activeHeaderTimeouts = new Set<HeaderTimeout>();
let globalHolds = 0;

/**
 * Holds the header time-out of every request of this process, running or
 * started before the release. For a utility process whose requests wait on
 * a credential prompt shown by the main process, which cannot tell which
 * of the worker's requests a challenge belongs to.
 */
export function holdHeaderTimeouts(): () => void {
  globalHolds++;
  for (const timeout of activeHeaderTimeouts) timeout.refresh();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    globalHolds--;
    for (const timeout of activeHeaderTimeouts) timeout.refresh();
  };
}

async function fetchOnce(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  bodyIdleTimeoutMs = Math.max(DEFAULT_BODY_IDLE_MS, timeoutMs),
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = new HeaderTimeout(timeoutMs, () => {
    timedOut = true;
    controller.abort();
  });
  // The caller's signal also ends the body, after this function returned.
  const signal = init.signal
    ? AbortSignal.any([controller.signal, init.signal])
    : controller.signal;

  try {
    const response = await transport(
      input,
      { ...init, signal },
      { holdTimeout: () => timeout.hold() },
    );
    return withBodyIdleTimeout(response, controller, bodyIdleTimeoutMs);
  } catch (error) {
    if (timedOut) {
      throw new HttpRequestError("HTTP request timed out", { timedOut: true });
    }
    throw error;
  } finally {
    timeout.stop();
  }
}

function isAbortFromCaller(error: unknown, signal?: AbortSignal): boolean {
  return Boolean(
    signal?.aborted &&
    (error === signal.reason ||
      (error instanceof DOMException && error.name === "AbortError")),
  );
}

/** Waits `ms`; an abort of `signal` ends the wait with its reason. */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason as Error);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
