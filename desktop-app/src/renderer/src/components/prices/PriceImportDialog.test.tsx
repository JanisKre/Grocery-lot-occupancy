// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { loadPrices, usePriceLoad } from "@renderer/lib/loadPrices";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { PriceImportDialog } from "./PriceImportDialog";

const watchlist = exampleWatchlist(exampleInput({ synthetic: false }));
const tickers = new Set(watchlist.stores.map((s) => s.ticker));

beforeEach(() => useWatchlistStore.setState({ active: watchlist }));

function open(
  provider: string | null,
  api: object = {},
  providerAllowed = true,
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <MemoryRouter>
      <PriceImportDialog symbol="EX2" role="chain" />
    </MemoryRouter>,
    {
      api: {
        priceStatus: async () => ({
          series: [{ symbol: "EX1", role: "chain" }],
          provider,
          providerAllowed,
        }),
        ...api,
      } as never,
    },
  );
}

describe("PriceImportDialog", () => {
  it("loads every chain without prices and the market with one click", async () => {
    const { api } = open("twelvedata");
    fireEvent.click(await screen.findByRole("button", { name: "Load now" }));
    expect(useViewStore.getState().priceImport).toBeNull();
    await waitFor(() => expect(usePriceLoad.getState().running).toBe(false));
    const asked = api.fetchPrices.mock.calls.map(([item]) => item.symbol);
    expect(asked.slice(0, 2)).toEqual(["EX2", "SPY"]);
    expect(asked).not.toContain("EX1");
    expect(asked).toHaveLength(tickers.size);
  });

  it("asks for a free key once and then loads", async () => {
    const { api } = open(null, {
      testPriceApiKey: async () => ({ ok: true, code: "ok" }),
    });
    const link = await screen.findByRole("link", { name: /Twelve Data/ });
    expect(link.getAttribute("href")).toBe("https://twelvedata.com/register");
    fireEvent.change(screen.getByLabelText(/API key/), {
      target: { value: "test-value" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.fetchPrices).toHaveBeenCalled());
    await waitFor(() => expect(usePriceLoad.getState().running).toBe(false));
  });

  it("does not keep a key the provider refuses", async () => {
    const { api } = open(null, {
      testPriceApiKey: async () => ({ ok: false, code: "rejected" }),
    });
    fireEvent.change(await screen.findByLabelText(/API key/), {
      target: { value: "test-value" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.deletePriceApiKey).toHaveBeenCalled());
    expect(api.fetchPrices).not.toHaveBeenCalled();
  });

  it("offers only the file when the administrator forbids providers", async () => {
    open(null, {}, false);
    expect(await screen.findByLabelText("Ticker")).toBeTruthy();
    expect(screen.queryByLabelText(/API key/)).toBeNull();
  });
});

describe("loadPrices", () => {
  const items = ["AAA", "BBB", "CCC"].map((symbol) => ({
    symbol,
    role: "chain" as const,
  }));

  it("goes on after an unknown ticker and stops at the limit", async () => {
    const { api } = renderWithProviders(<div />, {
      api: {
        fetchPrices: (async ({ symbol }: { symbol: string }) => {
          if (symbol === "AAA") throw new Error("PRICE_SYMBOL_UNKNOWN: AAA");
          if (symbol === "BBB") throw new Error("PRICE_LIMIT_REACHED: used up");
        }) as never,
      },
    });
    await loadPrices(items);
    expect(api.fetchPrices).toHaveBeenCalledTimes(2);
    expect(usePriceLoad.getState().running).toBe(false);
  });
});
