// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { ChainsDialog } from "./ChainsDialog";

const watchlist = exampleWatchlist(exampleInput({ synthetic: false }));
const { chain, ticker } = watchlist.stores[0];
const own = watchlist.stores.filter((s) => s.ticker === ticker);

beforeEach(() => useWatchlistStore.setState({ active: watchlist }));

async function askToRemove(): Promise<{
  api: ReturnType<typeof renderWithProviders>["api"];
  confirm: HTMLElement;
}> {
  const { api } = renderWithProviders(<ChainsDialog />, {
    api: {
      storeOccupancy: async () => [],
      listWatchlists: async () => [],
      priceStatus: async () => ({
        series: [{ symbol: ticker, role: "chain", to: "2026-12-18" }],
        provider: null,
        providerAllowed: true,
      }),
    } as never,
  });
  await screen.findByText("Dec 18, 2026");
  fireEvent.click(screen.getByRole("button", { name: `Remove ${chain}` }));
  return {
    api,
    confirm: await screen.findByRole("dialog", { name: `Remove ${chain}?` }),
  };
}

describe("ChainsDialog", () => {
  it("removes a chain with all its stores and keeps its prices", async () => {
    const { api, confirm } = await askToRemove();
    expect(confirm.textContent).toContain(`${own.length} stores`);
    expect(api.removeStores).not.toHaveBeenCalled();
    fireEvent.click(
      within(confirm).getByRole("button", { name: "Remove chain" }),
    );
    await waitFor(() =>
      expect(api.removeStores).toHaveBeenCalledWith({
        watchlistId: watchlist.id,
        storeIds: own.map((s) => s.id),
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: `Remove ${chain}` }),
      ).toBeNull(),
    );
    expect(api.removePrices).not.toHaveBeenCalled();
  });

  it("removes the prices too when asked to", async () => {
    const { api, confirm } = await askToRemove();
    fireEvent.click(within(confirm).getByRole("checkbox"));
    fireEvent.click(
      within(confirm).getByRole("button", { name: "Remove chain" }),
    );
    await waitFor(() =>
      expect(api.removePrices).toHaveBeenCalledWith({
        symbol: ticker,
        role: "chain",
      }),
    );
  });

  it("leads to more stores", () => {
    renderWithProviders(<ChainsDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Add stores" }));
    expect(useViewStore.getState()).toMatchObject({
      chains: false,
      addStores: "chains",
    });
  });
});
