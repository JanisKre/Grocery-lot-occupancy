// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Job, WatchlistSummary } from "@shared/types";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import i18n from "@renderer/i18n";
import { StartScreen } from "@renderer/components/common/StartScreen";
import { AnalyseButton } from "@renderer/components/layout/AnalyseButton";
import { JobNotifier } from "@renderer/components/layout/JobNotifier";
import { FailedBar, JobBars } from "@renderer/components/layout/StatusBars";
import { ModelInstallWizard } from "@renderer/components/model/ModelInstallWizard";
import { remainingText } from "@renderer/lib/jobText";
import { notify } from "@renderer/lib/notify";
import { remainingMs } from "@renderer/lib/useAnalyse";
import { useJobStore } from "@renderer/store/jobStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

beforeEach(() => {
  useViewStore.setState(useViewStore.getInitialState(), true);
  useWatchlistStore.setState({ list: [], active: null, revision: 0 });
  useJobStore.setState({ jobs: {} });
});

describe("StartScreen", () => {
  it("asks the question and opens the example or the choice of stores", async () => {
    const example = exampleWatchlist(exampleInput());
    const { api } = renderWithProviders(<StartScreen />, {
      api: {
        createExampleWatchlist: async () => example,
        listWatchlists: async () => [],
      },
    });
    expect(
      screen.getByRole("heading", {
        name: /^Fuller parking lots, rising share/,
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose real stores" }));
    expect(useViewStore.getState().addStores).toBe("chains");
    fireEvent.click(screen.getByRole("button", { name: "See the example" }));
    await waitFor(() =>
      expect(useWatchlistStore.getState().active?.synthetic).toBe(true),
    );
    expect(api.createExampleWatchlist).toHaveBeenCalledOnce();
  });

  it("tries 30 Walmart stores and analyses them at once", async () => {
    const list = { id: "new", name: "Walmart", stores: [] } as never;
    const { api } = renderWithProviders(<StartScreen />, {
      api: {
        sampleCatalogue: async () =>
          ({ stores: [{ name: "Walmart 1" }], chains: [] }) as never,
        createWatchlist: async () => list,
        listWatchlists: async () => [],
        addStores: async () =>
          ({ added: [{ id: "a" }], duplicates: 0, merged: [] }) as never,
        startJob: async () => ({ id: "j", state: "running" }) as never,
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Or try 30 Walmart stores" }),
    );
    await waitFor(() =>
      expect(api.startJob).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "analyse", watchlistId: "new" }),
      ),
    );
    expect(api.sampleCatalogue).toHaveBeenCalledWith(
      expect.objectContaining({ tickers: ["WMT"], perChain: 30 }),
    );
    expect(api.createWatchlist).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Walmart, trial" }),
    );
  });
});

const running = {
  id: "j",
  kind: "analyse",
  watchlistId: "w1",
  state: "running",
  total: 169,
  done: 11,
  failed: 0,
  failures: [],
  skipped: {},
  awaitingMap: 0,
  startedAt: "2026-12-22T10:00:00.000Z",
  current: null,
} as unknown as Job;

describe("AnalyseButton", () => {
  const input = exampleInput({ synthetic: false });
  const mount = (
    last?: Partial<Job>,
  ): ReturnType<typeof renderWithProviders> => {
    useWatchlistStore.setState({ active: exampleWatchlist(input) });
    useJobStore.setState({ jobs: last ? { j: { ...running, ...last } } : {} });
    return renderWithProviders(<AnalyseButton />, {
      api: { storeOccupancy: async () => [] },
    });
  };

  it("starts one job for the whole list", async () => {
    const { api } = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Count cars" }));
    await waitFor(() =>
      expect(api.startJob).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "analyse", watchlistId: "w1" }),
      ),
    );
  });

  it("makes way for the running job and offers what failed again", async () => {
    const { unmount } = mount({});
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    mount({ state: "done", failed: 3 });
    expect(
      await screen.findByRole("button", { name: /^Try \d+ stores again$/ }),
    ).toBeTruthy();
  });

  it("stays away from the example", () => {
    useWatchlistStore.setState({ active: exampleWatchlist(exampleInput()) });
    renderWithProviders(<AnalyseButton />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("JobBars", () => {
  const show = (current: unknown, change: Partial<Job> = {}): void =>
    act(() =>
      useJobStore.setState({
        jobs: { j: { ...running, ...change, current } as Job },
      }),
    );

  it("says store, step and image, and loads the detector by the way", () => {
    useWatchlistStore.setState({ list: [{ id: "w1" } as WatchlistSummary] });
    useJobStore.setState({ jobs: { j: running }, heardAt: {} });
    renderWithProviders(<JobBars />);
    const bar = screen.getByTestId("job-bar");
    expect(bar.textContent).toContain("Store 12 of 169");
    const at = { storeId: "s", name: "Shop" };
    show({
      ...at,
      phase: "model",
      receivedBytes: 31 * 1024 ** 2,
      totalBytes: 104 * 1024 ** 2,
    });
    expect(bar.textContent).toMatch(/Getting ready.*31 of 104 MB/);
    show({ ...at, phase: "model" });
    expect(bar.textContent).toMatch(/loading the car detection, only/);
    show({ ...at, phase: "outline" });
    expect(bar.textContent).toContain("Shop · finding the parking lot");
    // Until the images are known there is no "image 0 of 0".
    show({ ...at, phase: "images" });
    expect(bar.textContent).toContain("Shop · looking for images");
    show({ ...at, phase: "count", imagesDone: 2, imagesTotal: 9 });
    expect(bar.textContent).toContain("image 3 of 9");
    act(() => useWatchlistStore.setState({ list: [] }));
    expect(screen.queryByTestId("job-bar")).toBeNull();
  });

  it("gives the remaining time from the pace, not from stores passed over", () => {
    const start = Date.parse(running.startedAt);
    const hour = 3_600_000;
    const job = { ...running, total: 21, done: 11 };
    expect(remainingMs(job, start + 11 * 60_000)).toBe(10 * 60_000);
    const passed = { ...job, skipped: { "up-to-date": 10 } };
    expect(remainingMs(passed, start + hour)).toBeNull();
    const t = i18n.getFixedT("en");
    expect(remainingText(t, job, start + 11 * 60_000)).toBe(
      "about 10 minutes left",
    );
    expect(remainingText(t, job, start + 11 * hour)).toBe(
      "about 10 hours left",
    );
  });

  it("names the stores that failed, and why, on request", async () => {
    const active = exampleWatchlist(exampleInput({ synthetic: false }));
    const [store] = active.stores;
    useWatchlistStore.setState({
      active,
      list: [{ id: "w1" } as WatchlistSummary],
    });
    useJobStore.setState({
      jobs: {
        j: {
          ...running,
          failed: 2,
          failures: [
            {
              storeId: store.id,
              name: store.name,
              error: "OSM_UNAVAILABLE: x",
            },
          ],
        },
      },
    });
    renderWithProviders(
      <MemoryRouter>
        <JobBars />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Why?" }));
    expect(
      await screen.findByRole("heading", { name: /OpenStreetMap/ }),
    ).toBeTruthy();
    expect(screen.getByText("and 1 more")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: store.name }));
    expect(useViewStore.getState().selectedStoreId).toBe(store.id);
  });
});

describe("a failed download of the car detection", () => {
  const failed = { ...running, state: "failed" as const };

  it("stays on the page with what to do, until the next run", async () => {
    useWatchlistStore.setState({
      active: exampleWatchlist(exampleInput({ synthetic: false })),
    });
    useJobStore.setState({
      jobs: { j: { ...failed, error: "MODEL_DOWNLOAD_FAILED: HTTP 503" } },
    });
    const { api } = renderWithProviders(<FailedBar />, {
      api: {
        startJob: async () => ({
          ...running,
          id: "k",
          startedAt: "2026-12-22T11:00:00.000Z",
        }),
      },
    });
    expect(screen.getByRole("alert").textContent).toMatch(
      /Counting did not work.*download of the car detection broke off\. Check the internet connection and try again/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.startJob).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("is told apart from a model that is not there", () => {
    const say = (message: string): string | null => {
      const { unmount } = renderWithProviders(<ModelInstallWizard />, {
        api: {
          downloadModel: (onChunk) => {
            onChunk({ type: "error", message });
            return () => undefined;
          },
        },
      });
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
      const text = screen.getByRole("dialog").textContent;
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
      unmount();
      return text;
    };
    expect(say("MODEL_DOWNLOAD_FAILED: x")).toMatch(/nothing is lost/);
    expect(say("MODEL_UNAVAILABLE: x")).toMatch(/put your own model/);
    expect(say("disk full")).toMatch(/The download failed: disk full/);
  });
});

describe("JobNotifier", () => {
  it("says how a job ended, and nothing about a deleted watchlist", () => {
    const said = {
      warning: vi.spyOn(notify, "warning").mockReturnValue(),
      info: vi.spyOn(notify, "info").mockReturnValue(),
      success: vi.spyOn(notify, "success").mockReturnValue(),
      error: vi.spyOn(notify, "error").mockReturnValue(),
    };
    const put = (change: Partial<Job>): void => {
      for (const spy of Object.values(said)) spy.mockClear();
      act(() => useJobStore.setState({ jobs: { j: running } }));
      act(() =>
        useJobStore.setState({ jobs: { j: { ...running, ...change } } }),
      );
    };
    useJobStore.setState({ jobs: { j: running } });
    renderWithProviders(<JobNotifier />);
    put({ state: "done" });
    expect(said.success).toHaveBeenCalledOnce();
    put({ state: "done", skipped: { "no-parking-mapped": 1 } });
    expect(said.warning).toHaveBeenCalledWith(
      "Counting finished",
      expect.anything(),
    );
    put({ state: "done", awaitingMap: 3 });
    expect(said.warning).toHaveBeenCalledWith("Counting finished", {
      description:
        "The map did not answer for 3 stores; the next analysis catches up",
    });
    put({ state: "cancelled" });
    expect(said.info).toHaveBeenCalledOnce();
    put({ state: "failed", error: "MODEL_UNAVAILABLE: x" });
    expect(said.error).toHaveBeenCalledOnce();
    put({ state: "removed" });
    for (const spy of Object.values(said)) expect(spy).not.toHaveBeenCalled();
  });
});
