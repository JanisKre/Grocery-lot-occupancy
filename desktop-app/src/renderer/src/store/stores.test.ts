// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { Job, JobEvent, Store, Watchlist } from "@shared/types";
import { installFakeApi } from "@renderer/test/renderWithProviders";
import { titleOf, useConversationStore } from "./conversationStore";
import { useJobStore } from "./jobStore";
import { useWatchlistStore } from "./watchlistStore";

const store = (id: string): Store => ({ id, name: id }) as Store;
const watchlist = (id: string, stores: Store[] = []): Watchlist => ({
  id,
  name: id,
  createdAt: "",
  updatedAt: "",
  synthetic: false,
  stores,
});

beforeEach(() => {
  localStorage.clear();
  useWatchlistStore.setState({ list: null, active: null, revision: 0 });
  useJobStore.setState({ jobs: {}, scans: {} });
});

describe("watchlistStore", () => {
  it("opens the watchlist that was open last", async () => {
    installFakeApi({
      listWatchlists: async () => [{ id: "a" }, { id: "b" }],
      loadWatchlist: async ({ watchlistId }: { watchlistId: string }) =>
        watchlist(watchlistId),
    } as never);
    await useWatchlistStore.getState().open("b");
    useWatchlistStore.setState({ active: null });
    await useWatchlistStore.getState().init();
    expect(useWatchlistStore.getState().active?.id).toBe("b");
  });

  it("opens another one, or none, after the open one is deleted", async () => {
    let list = [{ id: "a" }, { id: "b" }];
    installFakeApi({
      listWatchlists: async () => list,
      loadWatchlist: async ({ watchlistId }: { watchlistId: string }) =>
        watchlist(watchlistId),
      deleteWatchlist: async ({ watchlistId }: { watchlistId: string }) => {
        list = list.filter((w) => w.id !== watchlistId);
      },
    } as never);
    const { open, remove } = useWatchlistStore.getState();
    await open("a");
    await remove("a");
    expect(useWatchlistStore.getState().active?.id).toBe("b");
    await remove("b");
    expect(useWatchlistStore.getState().active).toBeNull();
  });

  it("sends a patch, takes the answer over and asks for new figures", async () => {
    const api = installFakeApi({
      updateStore: async () => ({ ...store("s1"), name: "New" }),
    } as never);
    useWatchlistStore.setState({
      active: watchlist("a", [store("s1"), store("s2")]),
    });
    await useWatchlistStore.getState().updateStore("s1", { name: "New" });
    expect(api.updateStore).toHaveBeenCalledWith({
      watchlistId: "a",
      storeId: "s1",
      patch: { name: "New" },
    });
    const { active, revision } = useWatchlistStore.getState();
    expect(active?.stores.map((s) => s.name)).toEqual(["New", "s2"]);
    expect(revision).toBe(1);
  });
});

describe("jobStore", () => {
  it("takes over changed stores without recomputing at each of them", () => {
    let push: (event: JobEvent) => void = () => undefined;
    installFakeApi({
      listJobs: async () => [],
      onJobEvent: (listener: typeof push) => {
        push = listener;
        return () => undefined;
      },
      onScanProgress: () => () => undefined,
    } as never);
    useWatchlistStore.setState({
      active: watchlist("a", [store("s1"), store("s2")]),
    });
    const stop = useJobStore.getState().follow();
    const job = { id: "j", kind: "outlines", watchlistId: "a" } as Job;
    for (const id of ["s1", "s2"])
      push({
        job: { ...job, state: "running" },
        store: { ...store(id), name: `${id} read` },
      } as JobEvent);
    const during = useWatchlistStore.getState();
    expect(during.active?.stores.map((s) => s.name)).toEqual([
      "s1 read",
      "s2 read",
    ]);
    expect(during.revision).toBeLessThanOrEqual(1);
    push({ job: { ...job, state: "done" } } as JobEvent);
    expect(useWatchlistStore.getState().revision).toBe(during.revision + 1);
    stop();
  });
});

describe("conversationStore", () => {
  it("names a conversation after its first question, cut at a word", () => {
    expect(titleOf([])).toBe("");
    expect(titleOf([{ role: "user", content: " Which\nstore? " }])).toBe(
      "Which store?",
    );
    const long = titleOf([{ role: "user", content: "word ".repeat(30) }]);
    expect(long.length).toBeLessThanOrEqual(49);
    expect(long).toMatch(/word…$/);
  });

  it("drops the last answer but keeps the question", () => {
    useConversationStore.setState({
      messages: [
        { role: "user", content: "a" },
        { role: "assistant", content: "b" },
        { role: "user", content: "c" },
        { role: "assistant", content: "d" },
      ],
    });
    useConversationStore.getState().dropLastAnswer();
    expect(
      useConversationStore.getState().messages.map((m) => m.content),
    ).toEqual(["a", "b", "c"]);
  });
});
