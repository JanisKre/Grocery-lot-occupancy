// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Watchlist } from "@shared/types";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { installFakeApi } from "@renderer/test/renderWithProviders";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { notify } from "./notify";
import { followOpenedWatchlists } from "./openedWatchlists";

type Opened = Parameters<Parameters<Window["api"]["onWatchlistOpened"]>[0]>[0];

const watchlist: Watchlist = {
  ...exampleWatchlist(exampleInput()),
  id: "from-file",
  name: "From a file",
};
let open: (event: Opened) => void;
const stop = vi.fn();

beforeEach(() => {
  useWatchlistStore.setState({ list: [], active: null, revision: 0 });
  installFakeApi({
    listWatchlists: async () => [],
    onWatchlistOpened: (listener) => {
      open = listener;
      return stop;
    },
  });
  vi.spyOn(notify, "success").mockReturnValue(undefined as never);
  vi.spyOn(notify, "error").mockReturnValue(undefined as never);
});
afterEach(() => vi.restoreAllMocks());

describe("followOpenedWatchlists", () => {
  it("shows the opened file, but only after the start has loaded", async () => {
    let started!: () => void;
    followOpenedWatchlists(new Promise<void>((done) => (started = done)));
    open({ fileName: "a.glo", watchlist, error: null } as unknown as Opened);
    await Promise.resolve();
    expect(useWatchlistStore.getState().active).toBeNull();
    started();
    await vi.waitFor(() => expect(notify.success).toHaveBeenCalledOnce());
    expect(useWatchlistStore.getState().active?.id).toBe("from-file");
    expect(vi.mocked(notify.success).mock.calls[0][0]).toContain("a.glo");
  });

  it("names the file and the reason when it cannot be read", () => {
    followOpenedWatchlists(Promise.resolve());
    open({
      fileName: "b.glo",
      watchlist: null,
      error: "WATCHLIST_FILE_INVALID: x",
    } as unknown as Opened);
    const [title, options] = vi.mocked(notify.error).mock.calls[0];
    expect(title).toContain("b.glo");
    expect(options?.description).toBeTruthy();
    expect(useWatchlistStore.getState().active).toBeNull();
  });

  it("stops listening", () => {
    expect(followOpenedWatchlists(Promise.resolve())).toBe(stop);
  });
});
