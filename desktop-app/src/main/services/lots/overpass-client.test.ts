/**
 * The time bounds of a lookup: a body that stalls after the headers, and a
 * walk across all mirrors.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureCustomOverpass,
  fetchOverpass,
  resetOverpassCircuits,
} from "./overpass-client";

/** A response whose headers arrive at once but whose body never completes. */
function stalledBodyResponse(): Response {
  // No source callbacks: the stream never enqueues and never closes.
  return new Response(new ReadableStream(), { status: 200 });
}

beforeEach(() => {
  vi.useFakeTimers();
  resetOverpassCircuits();
});

afterEach(() => {
  configureCustomOverpass(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("fetchOverpass", () => {
  it("gives up on a body that stalls after the headers and tries the next mirror", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(stalledBodyResponse())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ elements: [{ id: 1 }] }), {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const pending = fetchOverpass<{ id: number }>("[out:json];node(1);out;");
    await vi.advanceTimersByTimeAsync(30_000);

    await expect(pending).resolves.toEqual({ elements: [{ id: 1 }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up once the overall budget is spent instead of walking every mirror", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(stalledBodyResponse()));
    vi.stubGlobal("fetch", fetchMock);

    const pending = fetchOverpass("[out:json];node(1);out;", {
      budgetMs: 5_000,
    });
    const failed = expect(pending).rejects.toThrow(
      /^OSM_UNAVAILABLE: .*overpass-api\.de: .*timed out/,
    );
    await vi.advanceTimersByTimeAsync(5_000);
    await failed;
    // One attempt consumed the whole budget; without it, 8 attempts × 30 s.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("a lookup without an answer", () => {
  it("names each server's failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const answers = [429, 504, 504];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const status = answers.shift();
        if (!status) throw new TypeError("connection refused");
        return new Response("", { status });
      }),
    );
    await expect(fetchOverpass("[out:json];")).rejects.toThrow(
      "OSM_UNAVAILABLE: no server answered (overpass-api.de: too many requests (429); overpass.kumi.systems: connection refused; lz4.overpass-api.de: connection refused; overpass.private.coffee: connection refused).",
    );
  });

  it("takes an error told with status 200 for a failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const answers = [
      "<html>runtime error: open64: No such file</html>",
      JSON.stringify({ elements: [], remark: "runtime error: timed out" }),
      JSON.stringify({ message: "busy" }),
      JSON.stringify({ elements: [{ id: 3 }] }),
    ];
    const fetchMock = vi.fn(async () => new Response(answers.shift()));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchOverpass("[out:json];")).resolves.toEqual({
      elements: [{ id: 3 }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("ends at once when it is cancelled while the body stalls", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(stalledBodyResponse()));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const pending = fetchOverpass("[out:json];", { signal: controller.signal });
    const ended = expect(pending).rejects.toThrow(/abort/);
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await ended;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("own Overpass server", () => {
  const ok = (): Response =>
    new Response(JSON.stringify({ elements: [{ id: 7 }] }), { status: 200 });

  it("asks the own server first", async () => {
    const fetchMock = vi.fn((_url: string) => Promise.resolve(ok()));
    vi.stubGlobal("fetch", fetchMock);
    configureCustomOverpass("http://localhost:12345/api/interpreter");

    await expect(fetchOverpass("[out:json];node(7);out;")).resolves.toEqual({
      elements: [{ id: 7 }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /^http:\/\/localhost:12345\/api\/interpreter\?data=/,
    );
  });

  it("falls back to the public servers when the own one is down", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED"))
      .mockResolvedValueOnce(ok());
    vi.stubGlobal("fetch", fetchMock);
    configureCustomOverpass("http://localhost:12345/api/interpreter");

    await expect(fetchOverpass("[out:json];node(7);out;")).resolves.toEqual({
      elements: [{ id: 7 }],
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toMatch(/overpass-api\.de/);
  });
});
