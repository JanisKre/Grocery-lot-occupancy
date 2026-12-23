// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { analyse, type AnalysisInput } from "@shared/analysis/assemble";
import type { Robustness } from "@shared/types";
import {
  analysisApi,
  EXAMPLE_QUERY,
  exampleInput,
  exampleWatchlist,
} from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { AnalysisControls } from "./AnalysisControls";
import { CrossChecks } from "./CrossChecks";
import { ExportDialog } from "./ExportDialog";
import { QuarterDialog } from "./QuarterDialog";
import { Regions } from "./Regions";

/** What the page shows of the measure of fill and of the checks beside it. */

const input = exampleInput();
const open = (change: Partial<AnalysisInput> = {}): AnalysisInput => {
  const next = { ...input, ...change };
  useWatchlistStore.setState({ active: exampleWatchlist(next), revision: 0 });
  return next;
};
const chain = analyse(input, EXAMPLE_QUERY).chain("EX1")!;
const { estimate } = chain.row;
const robustness = chain.robustness!;

beforeEach(() => {
  useViewStore.setState(useViewStore.getInitialState(), true);
  open();
});

describe("the choice of measure", () => {
  const option = (name: string): HTMLButtonElement =>
    screen.getByRole<HTMLButtonElement>("radio", { name });
  const show = (): void => {
    renderWithProviders(<AnalysisControls />);
    fireEvent.click(screen.getByRole("button"));
  };

  it("starts with the fill as counted and explains the chosen one", () => {
    show();
    expect(option("As counted").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(option("Against neighbors"));
    expect(useViewStore.getState().measure).toBe("scene-adjusted");
    expect(screen.getByText(/^Each lot less the lots of other/)).toBeTruthy();
  });

  it("disables what the store list cannot give, and says why", () => {
    open({
      stores: input.stores.filter((s) => s.ticker === "EX1").slice(0, 4),
    });
    show();
    expect(option("As counted").disabled).toBe(false);
    expect(option("Adjusted for the day").disabled).toBe(true);
    expect(option("Against neighbors").disabled).toBe(true);
    const help = screen.getByText(/needs at least 10 stores/).textContent;
    expect(help).toMatch(/needs stores of a second listed chain/);
  });
});

describe("cross-checks", () => {
  const show = (
    change: Partial<Robustness>,
    answer = estimate,
  ): ReturnType<typeof renderWithProviders> => {
    const shown = renderWithProviders(
      <CrossChecks
        estimate={answer}
        robustness={{ ...robustness, ...change }}
        scope="chain"
      />,
    );
    const fold = screen.queryByRole("button", { name: /^Cross-checks/ });
    if (fold) fireEvent.click(fold);
    return shown;
  };

  it("set every result beside what to expect of it", () => {
    show({
      closedDays: { images: 14, stores: 9, needed: 10, fill: 3, openFill: 51 },
    });
    expect(screen.getByTestId("check-answer").textContent).toMatch(
      /r \+0\.18, −0\.14 to \+0\.47 \(39 quarters\)/,
    );
    expect(screen.getByTestId("check-other-chain").textContent).toMatch(
      /in 95% of 999 draws, own fill \+0\.18/,
    );
    expect(screen.getByTestId("check-closed-days").textContent).toMatch(
      /3\.0% full in 14 images, 51\.0% on open days/,
    );
    expect(screen.getByTestId("cross-checks").textContent).not.toMatch(
      /significan|p-value/i,
    );
  });

  it("say what is missing instead of a figure", () => {
    show({
      otherChain: {
        ...robustness.otherChain!,
        ...{ r: null, median: null, low: null, high: null, draws: 0 },
        ...{ n: 7, needed: 12, reason: "few-quarters" },
      },
      closedDays: {
        ...{ images: 3, stores: 2, needed: 10, fill: null, openFill: null },
      },
    });
    expect(screen.getByTestId("check-other-chain").textContent).toMatch(
      /7 of 12 quarters needed$/,
    );
    expect(screen.getByTestId("check-closed-days").textContent).toMatch(
      /3 of 10 images needed$/,
    );
  });

  it("are not there without an answer to check", () => {
    show({}, { ...estimate, r: null, low: null, high: null });
    expect(screen.queryByText("Cross-checks")).toBeNull();
  });
});

describe("regions", () => {
  it("show where the compared stores are, or nothing at all", () => {
    const { unmount } = renderWithProviders(
      <Regions regions={[{ region: "unknown", stores: 46, paired: 44 }]} />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    renderWithProviders(
      <Regions
        regions={[
          { region: "midwest", stores: 40, paired: 30 },
          { region: "south", stores: 10, paired: 1 },
        ]}
      />,
    );
    const fold = screen.getByRole("button", { name: /31 of 50 stores/ });
    fireEvent.click(fold);
    expect(screen.getByTestId("regions").textContent).toMatch(
      /Midwest403075%South10110%/,
    );
  });
});

describe("a quarter", () => {
  const { periodEnd } = chain.quarters.findLast((q) => q.change.value != null)!;
  const show = (shown: AnalysisInput): void => {
    renderWithProviders(<QuarterDialog ticker="EX1" periodEnd={periodEnd} />, {
      api: analysisApi(shown),
    });
  };

  it("gives the interval of its change and other weights", async () => {
    show(input);
    // No state is known, so nothing is said about regions.
    expect((await screen.findByTestId("sureness")).textContent).toMatch(
      /^95% interval of the change: −1\.7\spp to \+4\.0\spp\. Weighted differently: every store alike \+1\.8\spp\.$/,
    );
  });

  it("weights by region where the states are known", async () => {
    const states = ["OH", "TX"];
    show(
      open({
        stores: input.stores.map((s, i) => ({ ...s, state: states[i % 2] })),
      }),
    );
    expect((await screen.findByTestId("sureness")).textContent).toMatch(
      /by region [+−]\d\.\d\spp\.$/,
    );
  });

  it("does not call a difference to the neighbors a fill rate", async () => {
    useViewStore.getState().set({ measure: "scene-adjusted" });
    show(input);
    expect(
      (await screen.findAllByText("Fill less the neighbors’")).length,
    ).toBe(2);
    expect(screen.queryByText("Fill rate")).toBeNull();
    expect(screen.queryByTestId("sureness")).toBeNull();
    expect(
      screen.getByText("Single images show fill as counted."),
    ).toBeTruthy();
  });
});

describe("the export", () => {
  it("asks for the measure shown and names it", async () => {
    useViewStore.getState().set({ measure: "day-adjusted", exportOpen: true });
    const { api } = renderWithProviders(<ExportDialog />, {
      api: {
        exportTable: async () => ({ path: null, rows: 0, withheld: 0 }),
      },
    });
    expect(screen.getByTestId("export-measure").textContent).toBe(
      "Fill in this table: adjusted for weekday and holidays.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() =>
      expect(api.exportTable.mock.lastCall?.[0]).toMatchObject({
        rows: "quarters",
        measure: "day-adjusted",
      }),
    );
  });
});
