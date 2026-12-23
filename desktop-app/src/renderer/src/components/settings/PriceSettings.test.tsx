// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { PriceJumpsDialog } from "@renderer/components/prices/PriceJumpsDialog";
import { parseResolution } from "./ImagerySettings";
import { PriceSettings } from "./PriceSettings";

beforeEach(() =>
  useWatchlistStore.setState({
    active: exampleWatchlist(exampleInput({ synthetic: false })),
  }),
);

describe("PriceSettings", () => {
  it("lists every ticker, also those without prices, and opens the import", async () => {
    renderWithProviders(
      <MemoryRouter>
        <PriceSettings />
      </MemoryRouter>,
      {
        api: {
          priceStatus: async () => ({
            series: [],
            provider: null,
            providerAllowed: true,
          }),
        } as never,
      },
    );
    const imports = await screen.findAllByRole("button", {
      name: /Import/,
    });
    expect(imports.length).toBeGreaterThanOrEqual(12);
    fireEvent.click(imports.at(-1)!);
    expect(useViewStore.getState().priceImport).not.toBeNull();
  });

  it("sends a key to the main process and never shows it", async () => {
    const { api } = renderWithProviders(
      <MemoryRouter>
        <PriceSettings />
      </MemoryRouter>,
      {
        api: {
          priceStatus: async () => ({
            series: [],
            provider: null,
            providerAllowed: true,
          }),
        } as never,
      },
    );
    const field = await screen.findByLabelText<HTMLInputElement>(/API key/);
    expect(field.type).toBe("password");
    fireEvent.change(field, { target: { value: "test-value" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.setPriceApiKey).toHaveBeenCalledWith({
        provider: "twelvedata",
        apiKey: "test-value",
      }),
    );
    await waitFor(() => expect(field.value).toBe(""));
  });
});

describe("PriceJumpsDialog", () => {
  it("asks for each large move and stores the answer", async () => {
    const jumps = [{ day: "2020-06-01", percent: -50, confirmed: false }];
    const { api } = renderWithProviders(
      <PriceJumpsDialog symbol="EX1" role="chain" />,
      {
        api: {
          priceStatus: async () => ({
            series: [{ symbol: "EX1", role: "chain", jumps }],
          }),
        } as never,
      },
    );
    const box = await screen.findByRole("checkbox", { name: /Real move/ });
    expect(box.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(box);
    await waitFor(() =>
      expect(api.confirmPriceJump).toHaveBeenCalledWith({
        symbol: "EX1",
        role: "chain",
        day: "2020-06-01",
        confirmed: true,
      }),
    );
  });
});

describe("large moves in the held-out period", () => {
  it("are announced by their number, where nothing can be checked yet", async () => {
    const info = {
      jumps: [],
      heldOutJumps: 2,
      from: "2017-01-03",
      to: "2026-12-18",
      sourceName: "x.csv",
      retrievedAt: "2026-12-22T10:00:00.000Z",
      hash: "abcdef0123",
      adjusted: true,
    };
    renderWithProviders(
      <MemoryRouter>
        <PriceSettings />
      </MemoryRouter>,
      {
        api: {
          priceStatus: async () => ({
            series: [
              { ...info, symbol: "EX1", role: "chain" },
              { ...info, symbol: "SPY", role: "market" },
            ],
            provider: null,
            providerAllowed: true,
          }),
        } as never,
      },
    );
    expect(await screen.findByText(/when you open that period/)).toBeTruthy();
    expect(screen.getByText(/open for every chain/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /large move/ })).toBeNull();
  });
});

describe("parseResolution", () => {
  it("reads both decimal signs and refuses what is no resolution", () => {
    expect(["0,2", " 0.15 "].map(parseResolution)).toEqual([0.2, 0.15]);
    expect(["", "0", "-1", "abc", "101"].map(parseResolution)).toEqual(
      Array(5).fill(null),
    );
  });
});
