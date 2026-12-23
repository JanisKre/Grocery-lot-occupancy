// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Store } from "@shared/types";
import {
  analysisApi,
  exampleInput,
  exampleWatchlist,
} from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useJobStore } from "@renderer/store/jobStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { StoresPage } from "./StoresPage";

// Leaflet draws nothing in jsdom; what matters here is around the map.
vi.mock("./LotMap", () => ({ LotMap: () => null }));
vi.mock("@renderer/components/map/StoresMap", () => ({
  StoresMap: () => <div data-testid="all-stores" />,
}));

function mount(
  change: (store: Store, index: number) => Store = (s) => s,
): ReturnType<typeof renderWithProviders> {
  const input = exampleInput({ synthetic: false });
  const all = { ...input, stores: input.stores.map(change) };
  useWatchlistStore.setState({ active: exampleWatchlist(all), revision: 0 });
  return renderWithProviders(
    <MemoryRouter>
      <StoresPage />
    </MemoryRouter>,
    {
      api: {
        ...analysisApi(all),
        startJob: async () => ({ id: "j", state: "running" }) as never,
      },
    },
  );
}

const isOn = (name: string): boolean =>
  screen.getByRole("radio", { name }).getAttribute("aria-checked") === "true";

beforeEach(() => {
  useViewStore.setState(useViewStore.getInitialState(), true);
  useJobStore.setState({ jobs: {} });
});

describe("StoresPage", () => {
  it("shows a store opened from the table in the list, and says so", async () => {
    const scrolled: Array<string | null> = [];
    const scroll = vi
      .spyOn(window.HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(function (this: HTMLElement) {
        scrolled.push(this.textContent);
      });
    act(() => useViewStore.getState().set({ storesView: "table" }));
    mount();
    expect(isOn("Table")).toBe(true);
    // Beyond the first 200 rows the list draws.
    const far = useWatchlistStore.getState().active!.stores[400];
    act(() => useViewStore.getState().showStore(far.id));
    // The store has the page to itself, with its own way back.
    expect(screen.queryByRole("radio", { name: "Map" })).toBeNull();
    const row = await screen.findByRole("button", {
      name: new RegExp(`^${far.name}`),
      current: true,
    });
    expect(row).toBeTruthy();
    expect(scrolled.some((text) => text?.startsWith(far.name))).toBe(true);
    scroll.mockRestore();

    fireEvent.click(screen.getByRole("button", { name: "Back to all stores" }));
    expect(isOn("Table")).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Map" }));
    expect(screen.getByTestId("all-stores")).toBeTruthy();
  });

  it("asks the map again for all stores it owes an answer", async () => {
    const { api } = mount((store, index) =>
      index < 2
        ? {
            ...store,
            lot: {
              ...store.lot!,
              source: "estimated",
              estimateReason: "no-map-answer",
            },
          }
        : store,
    );
    expect(
      await screen.findByText(/^The map did not answer for 2 stores/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask the map again" }));
    const { stores } = useWatchlistStore.getState().active!;
    await waitFor(() =>
      expect(api.startJob).toHaveBeenCalledWith(
        expect.objectContaining({ storeIds: [stores[0].id, stores[1].id] }),
      ),
    );
  });
});
