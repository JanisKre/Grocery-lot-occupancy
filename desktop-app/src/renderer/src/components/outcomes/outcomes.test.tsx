// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { OutcomePreview } from "@shared/types";
import {
  analysisApi,
  EXAMPLE_QUERY,
  exampleInput,
  exampleWatchlist,
} from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { OutcomeImportDialog } from "./OutcomeImportDialog";
import { OutcomeLinks } from "./OutcomeLinks";

const synthetic = exampleInput();
const real = exampleInput({ synthetic: false });

beforeEach(() =>
  useWatchlistStore.setState({ active: exampleWatchlist(synthetic) }),
);

const PREVIEW: OutcomePreview = {
  problems: [],
  values: 12,
  chains: 2,
  heldOut: 3,
  from: "2020-01-31",
  to: "2025-04-30",
};

describe("OutcomeLinks", () => {
  it("shows a verdict with interval and quarters for each step", async () => {
    renderWithProviders(<OutcomeLinks query={EXAMPLE_QUERY} ticker={null} />, {
      api: analysisApi(synthetic),
    });
    const visits = await screen.findByTestId("link-transactions");
    expect(
      within(visits).getByText(/^[+−]\d\.\d\d to [+−]\d\.\d\d$/),
    ).toBeTruthy();
    expect(screen.getByTestId("link-return")).toBeTruthy();
    expect(screen.getByText("Invented figures")).toBeTruthy();
    // The example takes no real figures.
    expect(screen.queryByRole("button", { name: /Import/ })).toBeNull();
  });

  it("says what a chain does not report, without a coefficient", async () => {
    renderWithProviders(<OutcomeLinks query={EXAMPLE_QUERY} ticker="EX6" />, {
      api: analysisApi(synthetic),
    });
    const visits = await screen.findByTestId("link-transactions");
    expect(within(visits).getByText("No figures imported")).toBeTruthy();
    expect(within(visits).getByText("–")).toBeTruthy();
  });

  it("lists the quarters and says which are withheld", async () => {
    renderWithProviders(<OutcomeLinks query={EXAMPLE_QUERY} ticker="EX1" />, {
      api: analysisApi(real),
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Every quarter" }),
    );
    expect(screen.getAllByText("withheld").length).toBeGreaterThan(3);
    fireEvent.click(
      screen.getByRole("button", { name: "Import reported figures" }),
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});

describe("OutcomeImportDialog", () => {
  const drop = (): void => {
    const file = new File(["ticker,value\n"], "figures.csv");
    // jsdom's File has no arrayBuffer in every version.
    file.arrayBuffer = async () => new TextEncoder().encode("x,y\n").buffer;
    fireEvent.change(
      screen.getByLabelText("Drop the CSV file here", { selector: "input" }),
      {
        target: { files: [file] },
      },
    );
  };

  it("says what the file holds and imports it on confirmation", async () => {
    const onClose = vi.fn();
    const { api } = renderWithProviders(
      <OutcomeImportDialog onClose={onClose} />,
      {
        api: {
          outcomeStatus: async () => [],
          previewOutcomeFile: async () => PREVIEW,
          importOutcomeFile: async () => [],
        },
      },
    );
    drop();
    expect(await screen.findByText(/12 figures of 2 chains/)).toBeTruthy();
    expect(screen.getByText(/^3 of them belong to the held-out/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.importOutcomeFile).toHaveBeenCalledWith({
      content: "x,y\n",
      fileName: "figures.csv",
    });
  });

  it("refuses a file with a problem and names the row", async () => {
    renderWithProviders(<OutcomeImportDialog onClose={vi.fn()} />, {
      api: {
        outcomeStatus: async () => [],
        previewOutcomeFile: async () => ({
          ...PREVIEW,
          problems: [{ code: "bad-value", row: 7, rows: 2 }],
        }),
      },
    });
    drop();
    expect(await screen.findByText(/no plain number from row 7/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Import" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("shows what the AI model proposes from a release and copies only checked rows", async () => {
    const proposeOutcomes = vi.fn(async () => ({
      proposals: [
        {
          measure: "comparable_sales" as const,
          value: -1.2,
          quote: "Comparable sales decreased 1.2%.",
          row: "KR,2024-08-17,comparable_sales,-1.2,0000056873-24-000045,2026-12-23",
        },
      ],
      header: "ticker,period_end,measure,value,accession,downloaded_on",
      readChars: 10,
      totalChars: 40,
      model: "m-1",
    }));
    const { api } = renderWithProviders(
      <OutcomeImportDialog onClose={vi.fn()} />,
      { api: { outcomeStatus: async () => [], proposeOutcomes } },
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Read figures from a release with AI",
      }),
    );
    const type = (label: string, value: string): void => {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    };
    const propose = screen.getByRole<HTMLButtonElement>("button", {
      name: "Propose figures",
    });
    type("Ticker", "kr");
    type("Quarter end", "2024-08-17");
    type("Text of the release", "Comparable sales decreased 1.2%.");
    expect(propose.disabled).toBe(true);
    type("Filing number", "0000056873-24-000045");
    fireEvent.click(propose);
    expect(
      await screen.findByText("“Comparable sales decreased 1.2%.”"),
    ).toBeTruthy();
    expect(proposeOutcomes).toHaveBeenCalledWith(
      expect.objectContaining({ ticker: "KR", periodEnd: "2024-08-17" }),
    );
    expect(screen.getByText(/first 10 of 40 characters/)).toBeTruthy();
    const copy = screen.getByRole<HTMLButtonElement>("button", {
      name: "Copy checked rows",
    });
    expect(copy.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(copy);
    await waitFor(() =>
      expect(api.writeClipboardText).toHaveBeenCalledWith({
        text: "ticker,period_end,measure,value,accession,downloaded_on\nKR,2024-08-17,comparable_sales,-1.2,0000056873-24-000045,2026-12-23\n",
      }),
    );
  });
});
