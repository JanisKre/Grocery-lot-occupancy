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
});
