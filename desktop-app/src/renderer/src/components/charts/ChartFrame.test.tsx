// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { PICTURE_ATTRIBUTE } from "@shared/constants";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { ChartFrame } from "./ChartFrame";

const marked = (): number =>
  document.querySelectorAll(`[${PICTURE_ATTRIBUTE}]`).length;

const picture = {
  ticker: "EX1",
  storeId: null,
  window: "announcement",
  knowledge: "hindsight",
  measure: "fill",
} as const;

describe("ChartFrame", () => {
  it("marks its card only while the picture is taken, also when that fails", async () => {
    useWatchlistStore.setState({ active: exampleWatchlist(exampleInput()) });
    let during = 0;
    const { api } = renderWithProviders(
      <ChartFrame title="Chart" picture={picture}>
        Content
      </ChartFrame>,
      {
        api: {
          captureView: async () => {
            during = marked();
            throw new Error("x");
          },
        },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: /picture/i }));
    await waitFor(() => expect(api.captureView).toHaveBeenCalledOnce());
    expect(api.captureView.mock.lastCall?.[0]).toMatchObject({
      ...picture,
      watchlistId: "w1",
      includePilotOnly: false,
    });
    expect(during).toBe(1);
    await waitFor(() => expect(marked()).toBe(0));
  });

  it("makes room for a table wider than the window", async () => {
    let width = "";
    renderWithProviders(
      <ChartFrame title="Table" picture={picture}>
        <div
          ref={(box) => {
            if (box) Object.defineProperty(box, "scrollWidth", { value: 300 });
          }}
        >
          <table />
        </div>
      </ChartFrame>,
      {
        api: {
          captureView: async () => {
            width = document.querySelector("figure")!.style.width;
            return { ok: false, path: null };
          },
        },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: /picture/i }));
    await waitFor(() => expect(width).toBe("300px"));
    await waitFor(() =>
      expect(document.querySelector("figure")!.style.width).toBe(""),
    );
  });
});
