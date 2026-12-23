// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { analyse, type AnalysisInput } from "@shared/analysis/assemble";
import {
  analysisApi,
  EXAMPLE_QUERY,
  exampleInput,
  exampleWatchlist,
} from "@renderer/test/exampleApi";
import type { EstimateReason } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { LinkPage } from "./LinkPage";

const initialView = useViewStore.getInitialState();

function mount(input: AnalysisInput): ReturnType<typeof renderWithProviders> {
  useWatchlistStore.setState({ active: exampleWatchlist(input), revision: 0 });
  return renderWithProviders(
    <MemoryRouter>
      <LinkPage />
    </MemoryRouter>,
    { api: analysisApi(input) },
  );
}

async function showAllChains(): Promise<void> {
  const chain = screen.getByRole("combobox", { name: "Chain" });
  fireEvent.keyDown(chain, { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("option", { name: "All chains" }), {
    key: "Enter",
  });
  await screen.findByTestId("screener");
}

/** Statistics, every quarter, settings and sources are behind one fold. */
async function openDetails(): Promise<void> {
  fireEvent.click(
    await screen.findByRole("button", { name: /^Details and calculation/ }),
  );
}

function openSettings(): void {
  fireEvent.click(screen.getByRole("button", { name: "How it is calculated" }));
}

beforeEach(() => useViewStore.setState(initialView, true));

describe("LinkPage", () => {
  it("answers in words first, with the disclaimer and the hindsight badge", async () => {
    mount(exampleInput());
    expect((await screen.findByTestId("verdict")).textContent).toMatch(
      /^In hindsight, .*In no quarter was enough known before the report/,
    );
    expect(screen.getByTestId("exploratory").textContent).toMatch(
      /^Exploratory\. Not investment advice\./,
    );
    expect(screen.getByTestId("hindsight-badge")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "No clear link" })).toBeTruthy();
    // The statistics wait until somebody asks for them.
    expect(screen.queryByText("95% interval")).toBeNull();
    await openDetails();
    // Every chart of the example says what it is.
    expect(screen.getAllByTestId("watermark").length).toBeGreaterThan(1);

    openSettings();
    fireEvent.click(screen.getByRole("radio", { name: /Known before/ }));
    await waitFor(() =>
      expect(screen.queryByTestId("hindsight-badge")).toBeNull(),
    );
  });

  it("shows no coefficient for a window that is not tested", async () => {
    mount(exampleInput());
    await openDetails();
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

  it("says before anything else that a share is no longer traded", async () => {
    mount(exampleInput());
    await screen.findByTestId("verdict");
    expect(screen.queryByTestId("delisted")).toBeNull();
    await showAllChains();
    fireEvent.click(within(screen.getByTestId("screener")).getByText("EX4"));
    expect((await screen.findByTestId("delisted")).textContent).toMatch(
      /has not been traded since 2021/,
    );
  });

  it("withholds the held-out period until it is opened on purpose", async () => {
    const { api } = mount(exampleInput({ synthetic: false }));
    // The answer says that something is left out, and leads to it.
    fireEvent.click(await screen.findByRole("button", { name: "See why" }));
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

  it("shows lots and share of the newest quarter, and that it does not count", async () => {
    mount(exampleInput());
    expect((await screen.findByTestId("question")).textContent).toBe(
      "Northfield Market: fuller parking lots, rising share?",
    );
    const latest = await screen.findByTestId("latest");
    expect(latest.textContent).toMatch(/^Latest quarter, to Oct 31, 2026/);
    expect(latest.textContent).toMatch(/outside the study period/);
    expect(latest.textContent).toMatch(/1\.0 points fuller/);
    expect(latest.textContent).toMatch(/2\.4 points worse than the market/);
    // The share's own move and the market's are both named.
    expect(latest.textContent).toMatch(/Share −0\.7%, market \+1\.6%/);
    expect(screen.queryByTestId("steps")).toBeNull();
    fireEvent.click(within(latest).getByRole("button", { name: "Details" }));
    expect(useViewStore.getState().quarter?.ticker).toBe("EX1");
  });

  it("says when the calculation was changed, and leads back", async () => {
    mount(exampleInput());
    await screen.findByTestId("verdict");
    expect(screen.queryByTestId("changed-settings")).toBeNull();
    act(() => useViewStore.getState().set({ knowledge: "known" }));
    await screen.findByTestId("changed-settings");
    fireEvent.click(
      screen.getByRole("button", { name: "Back to the default" }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("changed-settings")).toBeNull(),
    );
    expect(useViewStore.getState().knowledge).toBe("hindsight");
  });

  it("names another measure of fill in the answer, and leads back", async () => {
    mount(exampleInput());
    expect((await screen.findByTestId("verdict")).textContent).not.toMatch(
      /Fill is/,
    );
    await openDetails();
    openSettings();
    fireEvent.click(
      screen.getByRole("radio", { name: "Adjusted for the day" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("verdict").textContent).toMatch(
        /Fill is adjusted for weekday and holidays here\.$/,
      ),
    );
    fireEvent.click(
      within(screen.getByTestId("changed-settings")).getByRole("button"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("verdict").textContent).not.toMatch(/Fill is/),
    );
    expect(useViewStore.getState().measure).toBe("fill");
  });

  it("says when the measure itself leaves too few stores", async () => {
    useViewStore.getState().set({ measure: "scene-adjusted" });
    mount(exampleInput());
    expect((await screen.findByTestId("steps")).textContent).toMatch(
      /In the best quarter 7 of 30 stores can be compared\. The chosen way to measure fill leaves images out/,
    );
  });

  it("keeps cross-checks, steps and reach in the details, closed at first", async () => {
    mount(exampleInput());
    await screen.findByTestId("verdict");
    expect(screen.queryByTestId("reach")).toBeNull();
    expect(screen.queryByText("Cross-checks")).toBeNull();
    await openDetails();
    expect(screen.getByTestId("reach").textContent).toMatch(
      /With 39 quarters, only a link of r\s=\s0\.44 or stronger .*85 for r\s=\s0\.3/,
    );
    expect(screen.queryByTestId("cross-checks")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Cross-checks/ }));
    expect(screen.getByTestId("check-quarter-later").textContent).toMatch(
      /weaker than the answer, not zero/,
    );
    // The example knows no closing days and no state of any store.
    expect(screen.queryByTestId("check-closed-days")).toBeNull();
    expect(screen.queryByText(/^Which stores the figures/)).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /^From the lot to the share price/ }),
    );
    expect(await screen.findByTestId("link-transactions")).toBeTruthy();
  });

  /** The page's main buttons, of which there is never a second one. */
  const mainButtons = (): Array<string | null> =>
    [
      ...document.querySelectorAll(
        'button[data-slot="button"][data-variant="default"]',
      ),
    ].map((b) => b.textContent);
  const estimated = (
    input: AnalysisInput,
    estimateReason: EstimateReason,
  ): AnalysisInput => ({
    ...input,
    stores: input.stores.map((store) => ({
      ...store,
      lot: { ...store.lot!, source: "estimated", estimateReason },
    })),
  });

  it("says that cars are counted but not usable, and asks the map again", async () => {
    const { api } = mount(
      estimated(exampleInput({ synthetic: false }), "no-map-answer"),
    );
    const verdict = await screen.findByTestId("verdict");
    await waitFor(() =>
      expect(verdict.textContent).toMatch(
        /^No answer yet: [\d,]+ cars are counted in [\d,]+ images, but none of them can be used\. Main reason: The area is only assumed/,
      ),
    );
    expect(screen.queryByText(/no cars are counted/)).toBeNull();
    await openDetails();
    const sources = screen.getByRole("region", { name: "Sources and limits" });
    expect(sources.textContent).toMatch(/Imagesnone of [\d,]+ can be used/);
    expect(sources.textContent).toMatch(/mostly: The area is only assumed/);

    expect(mainButtons()).toEqual(["Ask the map again"]);
    expect(screen.getByRole("button", { name: "Draw the lot" })).toBeTruthy();
    expect(screen.queryByText(/until you draw/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ask the map again" }));
    const own = useWatchlistStore
      .getState()
      .active!.stores.filter((s) => s.ticker === "EX1" && s.ownLot !== false)
      .map((s) => s.id);
    await waitFor(() =>
      expect(api.startJob).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "analyse", storeIds: own }),
      ),
    );
  });

  it("has the lot drawn first where the map knows none", async () => {
    mount(
      estimated(
        exampleInput({ synthetic: false, prices: new Map(), market: null }),
        "not-mapped",
      ),
    );
    await screen.findByTestId("verdict");
    await waitFor(() => expect(mainButtons()).toEqual(["Draw the lot"]));
    expect(
      screen.getByRole("button", { name: "Ask the map again" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load prices" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Draw the lot" }));
    expect(useViewStore.getState().store).toMatchObject({
      tab: "lot",
      aim: "draw",
    });
  });

  it("keeps every way out beside its line once there is an answer", async () => {
    const input = exampleInput({ synthetic: false });
    const [first, second] = input.stores.filter((s) => s.ticker === "EX1");
    useViewStore.getState().set({ ticker: "EX1" });
    mount({
      ...input,
      stores: input.stores.map((s) =>
        s === first
          ? {
              ...s,
              ownLot: undefined,
              lot: { ...s.lot!, source: "osm", mayBeShared: ["too-large"] },
            }
          : s === second
            ? {
                ...s,
                lot: {
                  ...s.lot!,
                  source: "estimated",
                  estimateReason: "not-mapped",
                },
              }
            : s,
      ),
    });
    await screen.findByTestId("verdict");
    expect(mainButtons()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "See why" }));
    expect(screen.getByRole("button", { name: "Check the lot" })).toBeTruthy();
    expect(screen.getByTestId("left-out").textContent).toMatch(
      /1 store left out until you draw its parking lot Draw the lotAsk the map again/,
    );
  });

  it("has no main button once there is an answer", async () => {
    mount(exampleInput({ synthetic: false }));
    await screen.findByTestId("verdict");
    await waitFor(() => expect(mainButtons()).toEqual([]));
  });

  it("shows the newest quarter that is not withheld, with its date", async () => {
    mount(exampleInput({ synthetic: false }));
    const latest = await screen.findByTestId("latest");
    const [, year] = /to \w+ \d+, (\d{4})/.exec(latest.textContent)!;
    expect(Number(year)).toBeLessThan(2025);
    expect(latest.textContent).toMatch(/Share [+−]\d+\.\d%/);
    expect(latest.textContent).not.toContain("Withheld");
  });

  it("asks for prices at the step and says so in the answer", async () => {
    mount(exampleInput({ synthetic: false, prices: new Map(), market: null }));
    expect((await screen.findByTestId("verdict")).textContent).toMatch(
      /^No answer yet: the share prices of Northfield Market are missing/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load prices" }));
    expect(useViewStore.getState().priceImport?.symbol).toBe("EX1");
  });

  it("shows no empty chart while there is neither a count nor a price", async () => {
    const { api } = mount(
      exampleInput({
        synthetic: false,
        scenes: new Map(),
        prices: new Map(),
        market: null,
      }),
    );
    expect((await screen.findByTestId("verdict")).textContent).toMatch(
      /^No answer yet: no cars are counted at/,
    );
    expect(screen.getByTestId("preview")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Count cars" }));
    await waitFor(() =>
      expect(api.startJob).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "analyse" }),
      ),
    );
  });

  it("keeps price line and reports of a chain without counts", async () => {
    mount(exampleInput({ synthetic: false, scenes: new Map() }));
    await screen.findByTestId("verdict");
    expect(screen.getByText("Adjusted close")).toBeTruthy();
    expect(screen.queryByText(/^Change in fill/)).toBeNull();
    expect(screen.getByText(/^Above it, on the same time axis/)).toBeTruthy();
  });

  it("shows single images while no quarter has enough stores", async () => {
    const input = exampleInput({ synthetic: false });
    const few = input.stores.filter((s) => s.ticker === "EX1").slice(0, 4);
    mount({ ...input, stores: few });
    expect(await screen.findByTestId("image-chart")).toBeTruthy();
    const chart = screen.getByRole("slider", { name: /^Single images/ });
    fireEvent.keyDown(chart, { key: "Home" });
    fireEvent.keyDown(chart, { key: "Enter" });
    const { selectedStoreId, shownScene } = useViewStore.getState();
    expect(few.some((s) => s.id === selectedStoreId)).toBe(true);
    expect(shownScene).toBeTruthy();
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

    await openDetails();
    openSettings();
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
    await openDetails();
    expect(screen.getAllByText(/known before the report$/).length).toBeTruthy();
    openSettings();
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
    await openDetails();
    const row = [...document.querySelectorAll("tbody tr")].at(-1)!;
    fireEvent.click(row.querySelector("td:last-child")!);
    expect(useViewStore.getState().quarter?.ticker).toBe("EX1");
  });

  it("marks a share move that contains a large one the user confirmed", async () => {
    const input = exampleInput();
    const { api } = mount(input);
    await openDetails();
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
    fireEvent.click(await screen.findByRole("button", { name: "See why" }));
    expect(await screen.findByText(/^3 quarters without a share/)).toBeTruthy();
    expect(screen.getByText(/^4 stores left out until/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check 1 large move" }));
    expect(useViewStore.getState().priceJumps?.role).toBe("chain");
  });
});
