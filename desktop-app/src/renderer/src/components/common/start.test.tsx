// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type {
  Job,
  Settings,
  StoreOccupancy,
  WatchlistSummary,
} from "@shared/types";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { Checklist } from "@renderer/components/layout/Checklist";
import { JobNotifier } from "@renderer/components/layout/JobNotifier";
import { JobBars } from "@renderer/components/layout/StatusBars";
import { notify } from "@renderer/lib/notify";
import { useJobStore } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { StartScreen } from "./StartScreen";

beforeEach(() => {
  useViewStore.setState(useViewStore.getInitialState(), true);
  useWatchlistStore.setState({ list: [], active: null, revision: 0 });
});

describe("StartScreen", () => {
  it("opens the example or the way to add stores", async () => {
    const example = exampleWatchlist(exampleInput());
    const { api } = renderWithProviders(<StartScreen />, {
      api: {
        createExampleWatchlist: async () => example,
        listWatchlists: async () => [],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add stores" }));
    expect(useViewStore.getState().addStores).toBe("chains");
    fireEvent.click(screen.getByRole("button", { name: "Open example" }));
    await waitFor(() =>
      expect(useWatchlistStore.getState().active?.synthetic).toBe(true),
    );
    expect(api.createExampleWatchlist).toHaveBeenCalledOnce();
  });
});

describe("Checklist", () => {
  const byStore = new Map<string, StoreOccupancy>();
  const mount = (synthetic: boolean, model: boolean): void => {
    useWatchlistStore.setState({
      active: exampleWatchlist(exampleInput({ synthetic })),
    });
    useSettingsStore.setState({
      settings: {} as Settings,
      model: { available: model } as never,
    });
    renderWithProviders(
      <MemoryRouter>
        <Checklist byStore={byStore} />
      </MemoryRouter>,
      { api: { priceStatus: async () => ({ series: [] }) } as never },
    );
  };

  it("lets counting wait for the detector", async () => {
    mount(false, false);
    const count = await screen.findByRole("button", { name: "Count vehicles" });
    expect((count as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(useViewStore.getState().modelWizardOpen).toBe(true);
  });

  it("starts the count once the detector is there", async () => {
    mount(false, true);
    const count = await screen.findByRole("button", { name: "Count vehicles" });
    expect((count as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps a failed step in view until it is tried again", async () => {
    const failed = {
      id: "j1",
      kind: "outlines",
      watchlistId: "w1",
      state: "failed",
      failed: 0,
      failures: [],
      startedAt: "2026-12-22T10:00:00.000Z",
      error: "OSM_UNAVAILABLE: x",
    } as unknown as Job;
    useJobStore.setState({ jobs: { j1: failed } });
    const active = exampleWatchlist(exampleInput({ synthetic: false }));
    useWatchlistStore.setState({
      active: {
        ...active,
        stores: active.stores.map((s) => ({ ...s, lot: undefined })),
      },
    });
    useSettingsStore.setState({ settings: {} as Settings });
    renderWithProviders(
      <MemoryRouter>
        <Checklist byStore={byStore} />
      </MemoryRouter>,
      { api: { priceStatus: async () => ({ series: [] }) } as never },
    );
    expect(await screen.findByText(/^Failed: /)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    useJobStore.setState({ jobs: {} });
  });

  it("names the stores that failed, and why, on request", async () => {
    const active = exampleWatchlist(exampleInput({ synthetic: false }));
    const [store] = active.stores;
    const done = {
      id: "j2",
      kind: "outlines",
      watchlistId: "w1",
      state: "done",
      total: 3,
      failed: 2,
      failures: [
        { storeId: store.id, name: store.name, error: "OSM_UNAVAILABLE: x" },
      ],
      skipped: {},
      startedAt: "2026-12-22T10:00:00.000Z",
    } as unknown as Job;
    useJobStore.setState({ jobs: { j2: done } });
    useWatchlistStore.setState({
      active: { ...active, stores: [{ ...store, lot: undefined }] },
    });
    useSettingsStore.setState({ settings: {} as Settings });
    renderWithProviders(
      <MemoryRouter>
        <Checklist byStore={byStore} />
      </MemoryRouter>,
      { api: { priceStatus: async () => ({ series: [] }) } as never },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Why?" }));
    expect(
      await screen.findByRole("heading", { name: /OpenStreetMap/ }),
    ).toBeTruthy();
    expect(screen.getByText("and 1 more")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: store.name }));
    expect(useViewStore.getState().store).toEqual({ id: store.id, tab: "lot" });
    useJobStore.setState({ jobs: {} });
  });

  it("asks for the lots that are probably shared, not for every lot", async () => {
    const active = exampleWatchlist(exampleInput({ synthetic: false }));
    const [first, second] = active.stores.filter((s) => s.lot);
    const open = { ...first, ownLot: undefined };
    const shared = {
      ...second,
      ownLot: undefined,
      lot: { ...second.lot!, mayBeShared: ["too-large" as const] },
    };
    useSettingsStore.setState({ settings: {} as Settings });
    const show = (stores: typeof active.stores): (() => void) => {
      useWatchlistStore.setState({ active: { ...active, stores } });
      return renderWithProviders(
        <MemoryRouter>
          <Checklist byStore={byStore} />
        </MemoryRouter>,
        { api: { priceStatus: async () => ({ series: [] }) } as never },
      ).unmount;
    };
    const unmount = show([open, shared]);
    expect(
      await screen.findByText(
        "1 store left out until you answer, optional: 1 lot nobody has looked at",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check the next one" }));
    expect(useViewStore.getState().store).toEqual({
      id: shared.id,
      tab: "lot",
    });
    unmount();
    show([open, { ...shared, ownLot: false }]);
    expect(
      await screen.findByText("optional: 1 lot nobody has looked at"),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Check the next one" }),
    ).toBeNull();
  });

  it("offers to draw a lot the map does not know, and never asks it again", async () => {
    const active = exampleWatchlist(exampleInput({ synthetic: false }));
    const [first, second] = active.stores;
    const lookup = { date: "2026-12-22", found: false as const };
    useSettingsStore.setState({ settings: {} as Settings });
    useWatchlistStore.setState({
      active: {
        ...active,
        stores: [first, { ...second, lot: undefined, lotLookup: lookup }],
      },
    });
    renderWithProviders(
      <MemoryRouter>
        <Checklist byStore={byStore} />
      </MemoryRouter>,
      { api: { priceStatus: async () => ({ series: [] }) } as never },
    );
    expect(
      await screen.findByText(/^1 store has no lot in OpenStreetMap/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read outlines" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Draw outline" }));
    expect(useViewStore.getState().store).toEqual({
      id: second.id,
      tab: "lot",
      aim: "draw",
    });
  });

  it("counts the images that wait for an answer and leads to the first", async () => {
    const active = exampleWatchlist(exampleInput({ synthetic: false }));
    const [store] = active.stores;
    useSettingsStore.setState({ settings: {} as Settings });
    useWatchlistStore.setState({ active: { ...active, stores: [store] } });
    renderWithProviders(
      <MemoryRouter>
        <Checklist
          byStore={
            new Map([
              [store.id, { counted: 5, toConfirm: 2 } as StoreOccupancy],
            ])
          }
        />
      </MemoryRouter>,
      { api: { priceStatus: async () => ({ series: [] }) } as never },
    );
    expect(await screen.findByText(/^2 almost empty images wait/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Look at the image" }));
    expect(useViewStore.getState().store).toMatchObject({ aim: "confirm" });
  });

  it("shows a running job only while its watchlist exists", () => {
    const job = {
      id: "j3",
      kind: "outlines",
      watchlistId: "w1",
      state: "running",
      total: 3,
      done: 1,
      failed: 0,
      failures: [],
      current: null,
    } as unknown as Job;
    useJobStore.setState({ jobs: { j3: job } });
    const w1 = { id: "w1" } as WatchlistSummary;
    useWatchlistStore.setState({ list: [w1] });
    renderWithProviders(<JobBars />);
    expect(screen.getByTestId("job-bar")).toBeTruthy();
    // Until the images are known there is no "image 0 of 0".
    const looking = {
      ...job,
      kind: "scan" as const,
      current: { storeId: "s", name: "Shop", imagesDone: 0, imagesTotal: 0 },
    };
    act(() => useJobStore.setState({ jobs: { j3: looking } }));
    expect(screen.getByText(/Shop · Looking for dated images/)).toBeTruthy();
    act(() => useWatchlistStore.setState({ list: [] }));
    expect(screen.queryByTestId("job-bar")).toBeNull();
    useJobStore.setState({ jobs: {} });
  });

  it("says what a job found, and nothing about a deleted watchlist", () => {
    const warning = vi.spyOn(notify, "warning").mockReturnValue();
    const info = vi.spyOn(notify, "info").mockReturnValue();
    const success = vi.spyOn(notify, "success").mockReturnValue();
    const job = {
      id: "j4",
      kind: "outlines",
      watchlistId: "w1",
      state: "running",
      total: 1,
      done: 0,
      failed: 0,
      failures: [],
      skipped: {},
    } as unknown as Job;
    const put = (change: Partial<Job>): void =>
      act(() => useJobStore.setState({ jobs: { j4: { ...job, ...change } } }));
    useJobStore.setState({ jobs: { j4: job } });
    renderWithProviders(<JobNotifier />);
    put({ state: "done", skipped: { "no-parking-mapped": 1 } });
    expect(warning).toHaveBeenCalledWith(
      "No lots found in OpenStreetMap",
      expect.anything(),
    );
    put({});
    warning.mockClear();
    put({ state: "removed" });
    for (const said of [info, success, warning])
      expect(said).not.toHaveBeenCalled();
    useJobStore.setState({ jobs: {} });
  });

  it("stays away from the example", () => {
    mount(true, false);
    expect(screen.queryByText("To the first result")).toBeNull();
  });
});
