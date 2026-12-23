// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { analyse } from "@shared/analysis/assemble";
import { EXAMPLE_QUERY, exampleInput } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ChainChart } from "./ChainChart";

function mount(
  input = exampleInput(),
  reportCloses: Record<string, number | null> = {},
): {
  slider: HTMLElement;
  onOpen: ReturnType<typeof vi.fn>;
  chain: NonNullable<ReturnType<ReturnType<typeof analyse>["chain"]>>;
} {
  const chain = analyse(input, EXAMPLE_QUERY).chain("EX1")!;
  const onOpen = vi.fn();
  renderWithProviders(
    <ChainChart
      quarters={chain.quarters}
      prices={
        chain.prices && {
          ...chain.prices,
          reportCloses: { ...chain.prices.reportCloses, ...reportCloses },
        }
      }
      metric="change"
      measure="fill"
      window="announcement"
      showThin={false}
      years={null}
      moves={{ chain: chain.row.prices, market: null }}
      onOpenQuarter={onOpen}
    />,
  );
  return { slider: screen.getByRole("slider"), onOpen, chain };
}

describe("ChainChart", () => {
  it("is read and opened with the keyboard", () => {
    const { slider, onOpen, chain } = mount();
    const last = chain.quarters.length;
    expect(slider.getAttribute("aria-valuemax")).toBe(String(last));
    expect(slider.getAttribute("aria-valuetext")).toMatch(/Oct 31, 2026/);

    fireEvent.keyDown(slider, { key: "Enter" });
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(slider.getAttribute("aria-valuenow")).toBe(String(last));
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith(chain.quarters[last - 2].periodEnd);

    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider.getAttribute("aria-valuenow")).toBe("1");
    fireEvent.keyDown(slider, { key: "Escape" });
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider.getAttribute("aria-valuenow")).toBe("1");
  });

  it("draws two panels on one time axis and hides what is held out", () => {
    const { chain } = mount(exampleInput({ synthetic: false }));
    expect(
      screen.getByText("Change in fill from a year earlier, percentage points"),
    ).toBeTruthy();
    expect(screen.getByText("Adjusted close")).toBeTruthy();
    expect(screen.getByText("Withheld")).toBeTruthy();
    expect(chain.prices?.withheldAfter).toBeTruthy();
  });

  it("draws a report without a close on its day at the axis", () => {
    const chain = analyse(exampleInput(), EXAMPLE_QUERY).chain("EX1")!;
    const [first] = Object.keys(chain.prices!.reportCloses);
    mount(exampleInput(), { [first]: null });
    const heights = [
      ...document.querySelectorAll('path[fill="var(--chart-2)"]'),
    ].map((path) => path.getAttribute("d")!.split(" ")[1].split("l")[0]);
    // 5 px above the lower edge of the price panel.
    expect(heights.filter((y) => y === "309")).toHaveLength(1);
  });

  it("leaves a panel without data out instead of drawing it empty", () => {
    const input = exampleInput();
    mount({
      ...input,
      stores: input.stores.filter((s) => s.ticker === "EX1").slice(0, 3),
    });
    expect(screen.queryByText(/^Change in fill/)).toBeNull();
    expect(screen.getByText("Adjusted close")).toBeTruthy();
  });
});
