// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { analyse, type AnalysisInput } from "@shared/analysis/assemble";
import {
  analysisApi,
  EXAMPLE_QUERY,
  exampleInput,
  exampleWatchlist,
} from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { SharePricePage } from "./SharePricePage";

const initialView = useViewStore.getInitialState();

function mount(input: AnalysisInput): ReturnType<typeof renderWithProviders> {
  useWatchlistStore.setState({ active: exampleWatchlist(input), revision: 0 });
  return renderWithProviders(
    <MemoryRouter>
      <SharePricePage />
    </MemoryRouter>,
    { api: analysisApi(input) },
  );
}

async function showAllChains(): Promise<void> {
  fireEvent.mouseDown(screen.getByRole("tab", { name: "All chains" }));
  await screen.findByTestId("screener");
}

beforeEach(() => useViewStore.setState(initialView, true));

describe("SharePricePage", () => {
  it("answers in words first, with the disclaimer and the hindsight badge", async () => {
    mount(exampleInput());
    expect((await screen.findByTestId("verdict")).textContent).toMatch(
      /^In hindsight, .*before the report in 0 of them/,
    );
    expect(screen.getByTestId("exploratory").textContent).toMatch(
      /^Exploratory\. Not investment advice\./,
    );
    expect(screen.getByTestId("hindsight-badge")).toBeTruthy();
    // Every chart of the example says what it is.
    expect(screen.getAllByTestId("watermark").length).toBeGreaterThan(1);

    fireEvent.click(screen.getByRole("radio", { name: /Known before/ }));
    await waitFor(() =>
      expect(screen.queryByTestId("hindsight-badge")).toBeNull(),
    );
  });

  it("shows no coefficient for a window that is not tested", async () => {
    mount(exampleInput());
    await screen.findByText("95% interval");
    act(() => useViewStore.getState().set({ window: "drift" }));
    await waitFor(() => expect(screen.queryByText("95% interval")).toBeNull());
  });

  it("lists the chains by their latest report, with a reason for every gap", async () => {
    mount(exampleInput());
    await screen.findByTestId("verdict");
    await showAllChains();
    const rows = [
      ...screen.getByTestId("screener").querySelectorAll("tbody tr"),
    ];
    expect(rows).toHaveLength(12);
    expect(
      rows.find((r) => r.textContent?.includes("EX7"))?.textContent,
    ).toMatch(/–No prices/);
    expect(rows[0].textContent).toMatch(/Not reported yet/);
    expect(rows.at(-1)?.textContent).toMatch(/listed until/);

    fireEvent.click(rows[0].querySelector("td:last-child")!);
    expect(useViewStore.getState().quarter).not.toBeNull();
  });

  it("withholds the held-out period until it is opened on purpose", async () => {
    const { api } = mount(exampleInput({ synthetic: false }));
    expect((await screen.findByTestId("held-out-count")).textContent).toMatch(
      /^8 quarters/,
    );
    expect(screen.queryByTestId("watermark")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Show held-out quarters" }),
    );
    expect(api.openHeldOut).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      [...dialog.querySelectorAll("button")].find(
        (b) => b.textContent === "Show held-out quarters",
      ) as HTMLButtonElement,
    );
    await waitFor(() => expect(api.openHeldOut).toHaveBeenCalledWith(["EX1"]));
    await waitFor(() =>
      expect(useViewStore.getState().includeHeldOut).toBe(true),
    );
  });

  it("says that prices are missing instead of showing an empty chart", async () => {
    mount(exampleInput({ synthetic: false, prices: new Map(), market: null }));
    expect((await screen.findByTestId("verdict")).textContent).toBe(
      "No verdict yet: prices for EX1 are missing.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Import prices" }));
    expect(useViewStore.getState().priceImport?.symbol).toBe("EX1");
  });

  it("keeps price line and reports of a chain without counts", async () => {
    mount(exampleInput({ synthetic: false, scenes: new Map() }));
    expect((await screen.findByTestId("verdict")).textContent).toMatch(
      /^No verdict yet: no vehicles are counted/,
    );
    expect(screen.getByText("No vehicles counted yet")).toBeTruthy();
    expect(screen.getByText("Adjusted close")).toBeTruthy();
    expect(screen.getByTestId("next-steps").textContent).toMatch(/^Next:/);
  });

  it("keeps the chain when a setting changes, and names what cannot be set", async () => {
    mount(exampleInput());
    await screen.findByTestId("verdict");
    expect(useViewStore.getState().ticker).toBe("EX1");
    act(() => useViewStore.getState().set({ knowledge: "known" }));
    await waitFor(() =>
      expect(screen.getByTestId("verdict").textContent).toMatch(
        /known before the report/,
      ),
    );
    expect(useViewStore.getState().ticker).toBe("EX1");

    act(() => useViewStore.getState().set({ window: "quarter" }));
    const known = screen.getByRole<HTMLButtonElement>("radio", {
      name: "Known before",
    });
    expect(known.disabled).toBe(true);
    expect(screen.getByText(/does not apply to the fiscal/)).toBeTruthy();
    act(() => useViewStore.getState().set({ window: "announcement" }));
    expect(known.getAttribute("aria-checked")).toBe("true");
  });

  it("names the day by which images were known, window by window", async () => {
    mount(exampleInput());
    await screen.findByTestId("verdict");
    expect(screen.getAllByText(/known before the report$/).length).toBeTruthy();
    act(() => useViewStore.getState().set({ window: "runup" }));
    expect(
      screen.getByRole("radio", { name: "Known at the quarter’s end" }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getAllByText(/known at the quarter’s end$/).length,
      ).toBeTruthy(),
    );
    expect(screen.queryByText(/known before the report$/)).toBeNull();
  });

  it("opens a quarter from its whole row", async () => {
    mount(exampleInput());
    await screen.findByTestId("verdict");
    const row = [...document.querySelectorAll("tbody tr")].at(-1)!;
    fireEvent.click(row.querySelector("td:last-child")!);
    expect(useViewStore.getState().quarter?.ticker).toBe("EX1");
  });

  it("marks a share move that contains a large one the user confirmed", async () => {
    const input = exampleInput();
    const { api } = mount(input);
    await screen.findByTestId("verdict");
    expect(screen.queryByText("large move confirmed by you")).toBeNull();
    const query = { ...EXAMPLE_QUERY, ticker: "EX1" };
    const chain = analyse(input, query).chain("EX1")!;
    const { to } = chain.quarters.find((q) => q.return.to)!.return;
    const jumps = [{ day: to!, percent: 40, confirmed: true }];
    api.analysisChain.mockResolvedValue({
      ...chain,
      row: { ...chain.row, prices: { ...chain.row.prices!, jumps } },
    });
    act(() => useWatchlistStore.getState().touch());
    expect(
      (await screen.findAllByText("large move confirmed by you")).length,
    ).toBeGreaterThan(0);
  });

  it("says how many quarters and stores wait for an answer", async () => {
    const input = exampleInput();
    const { api } = mount(input);
    await screen.findByTestId("verdict");
    const query = { ...EXAMPLE_QUERY, ticker: "EX1" };
    const chain = analyse(input, query).chain("EX1")!;
    const { row } = chain;
    api.analysisChain.mockResolvedValue({
      ...chain,
      row: {
        ...row,
        jumpQuarters: 3,
        stores: { ...row.stores, lotUnanswered: 4 },
        prices: {
          ...row.prices!,
          jumps: [{ day: "2020-03-02", percent: 40, confirmed: false }],
        },
      },
    });
    act(() => useWatchlistStore.getState().touch());
    expect(await screen.findByText(/^3 quarters without a share/)).toBeTruthy();
    expect(screen.getByText(/^4 stores left out until/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check 1 large move" }));
    expect(useViewStore.getState().priceJumps?.role).toBe("chain");
  });
});
