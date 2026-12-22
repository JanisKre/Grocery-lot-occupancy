import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC, IPC_PUSH, IPC_STREAM } from "@shared/ipc-channels";
import type { GloApi } from "./index";

const electron = vi.hoisted(() => ({
  exposed: {} as Record<string, unknown>,
  invoke: vi.fn(),
  send: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
}));

vi.mock("electron", () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, value: unknown) => {
      electron.exposed[key] = value;
    },
  },
  ipcRenderer: electron,
}));

await import("./index");
const api = electron.exposed.api as GloApi;
// Subscribed to at once, so that no message comes too early.
const [[openedChannel, opened]] = electron.on.mock.calls;

beforeEach(() => vi.clearAllMocks());

describe("window.api", () => {
  it("is the only thing exposed and holds functions only", () => {
    expect(Object.keys(electron.exposed)).toEqual(["api"]);
    for (const method of Object.values(api))
      expect(method).toBeTypeOf("function");
  });

  it("keeps an opened watchlist file until the window listens", () => {
    opened({}, { fileName: "early.glo" });
    const listener = vi.fn();
    const stop = api.onWatchlistOpened(listener);
    expect(listener).toHaveBeenCalledExactlyOnceWith({ fileName: "early.glo" });
    opened({}, { fileName: "late.glo" });
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    opened({}, { fileName: "later.glo" });
    expect(listener).toHaveBeenCalledTimes(2);
    api.onWatchlistOpened(listener)();
    expect(listener).toHaveBeenLastCalledWith({ fileName: "later.glo" });
  });

  it("has a method for every channel", () => {
    // Streams and subscriptions take a listener; the rest invokes.
    for (const method of Object.values(api))
      (method as (a: unknown, b: unknown) => unknown)(vi.fn(), vi.fn());
    const used = (calls: unknown[][]): unknown[] => calls.map(([c]) => c);
    expect(new Set(used(electron.invoke.mock.calls))).toEqual(
      new Set(Object.values(IPC)),
    );
    expect(electron.invoke).toHaveBeenCalledTimes(Object.values(IPC).length);
    expect(new Set(used(electron.send.mock.calls))).toEqual(
      new Set(Object.values(IPC_STREAM)),
    );
    expect([openedChannel, ...used(electron.on.mock.calls)]).toEqual(
      expect.arrayContaining(Object.values(IPC_PUSH)),
    );
  });

  it("passes a pushed message on without the event, until unsubscribed", () => {
    const listener = vi.fn();
    const stop = api.onJobEvent(listener);
    const [channel, handler] = electron.on.mock.calls[0];
    handler({ sender: "secret" }, { job: 1 });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ job: 1 });
    stop();
    expect(electron.removeListener).toHaveBeenCalledWith(channel, handler);
  });

  it("streams on a channel of its own and cancels it", () => {
    const stop = api.llmStream({ messages: [], watchlistId: null }, vi.fn());
    const [channel, envelope] = electron.send.mock.calls[0];
    expect(channel).toBe("llm:stream");
    expect(electron.on.mock.calls[0][0]).toBe(
      `llm:stream:${envelope.streamId}`,
    );
    stop();
    expect(electron.send).toHaveBeenLastCalledWith("llm:stream:cancel", {
      streamId: envelope.streamId,
    });
  });
});
