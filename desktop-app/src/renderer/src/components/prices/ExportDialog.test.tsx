// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { ExportDialog } from "./ExportDialog";

beforeEach(() => {
  useWatchlistStore.setState({
    active: exampleWatchlist(exampleInput({ synthetic: false })),
  });
  useViewStore.getState().set({ exportOpen: true });
});

describe("ExportDialog", () => {
  it("leaves pilot images out unless asked and says how many", async () => {
    const { api } = renderWithProviders(<ExportDialog />, {
      api: {
        exportTable: async () => ({ path: null, rows: 0, withheld: 42 }),
      } as never,
    });
    fireEvent.click(screen.getByRole("button", { name: "Save file" }));
    expect(await screen.findByText(/42/)).toBeTruthy();
    expect(api.exportTable.mock.lastCall?.[0]).toMatchObject({
      includePilotOnly: false,
    });

    fireEvent.click(screen.getByRole("checkbox", { name: /pilot images/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() =>
      expect(api.exportTable.mock.lastCall?.[0]).toMatchObject({
        includePilotOnly: true,
      }),
    );
  });

  it("writes the replication package without a format, and without prices", async () => {
    const { api } = renderWithProviders(<ExportDialog />, {
      api: {
        exportReplication: async () => ({
          path: "/tmp/r.zip",
          images: 7,
          withheld: 0,
        }),
      },
    });
    const rows = screen.getByRole("combobox", { name: "One row per" });
    fireEvent.keyDown(rows, { key: "ArrowDown" });
    fireEvent.click(
      await screen.findByRole("option", { name: "Replication package (.zip)" }),
    );
    expect(await screen.findByText(/computes the change again/)).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Format" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() =>
      expect(api.exportReplication).toHaveBeenCalledWith({
        watchlistId: useWatchlistStore.getState().active!.id,
        includePilotOnly: false,
      }),
    );
    expect(api.exportTable).not.toHaveBeenCalled();
  });

  it("writes the report draft with the window and measure of the page", async () => {
    const { api } = renderWithProviders(<ExportDialog />, {
      api: { exportReport: async () => ({ path: "/tmp/r.md" }) },
    });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "One row per" }), {
      key: "ArrowDown",
    });
    fireEvent.click(
      await screen.findByRole("option", {
        name: "Report draft (.md, English)",
      }),
    );
    expect(await screen.findByText(/no AI model writes it/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() =>
      expect(api.exportReport.mock.lastCall?.[0]).toMatchObject({
        window: "announcement",
        measure: "fill",
        includePilotOnly: false,
      }),
    );
  });
});
