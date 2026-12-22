// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { storeOccupancy } from "@shared/analysis/occupancy";
import { exampleInput } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useViewStore } from "@renderer/store/viewStore";
import { StoreTable } from "./StoreTable";

const input = exampleInput();
const byStore = new Map(
  input.stores.map((s) => [
    s.id,
    storeOccupancy(s, input.scenes.get(s.id) ?? [], input.instrument),
  ]),
);

const firstCells = (): Array<string | null> =>
  [...document.querySelectorAll("tbody tr")].map(
    (row) => row.querySelector("td")!.textContent,
  );

describe("StoreTable", () => {
  it("shows a page, searches, and opens a store", () => {
    renderWithProviders(
      <StoreTable stores={input.stores} byStore={byStore as never} />,
    );
    expect(firstCells()).toHaveLength(50);
    // Numbers in names count as numbers: 2 comes before 10.
    expect(firstCells().slice(0, 3)).toEqual([
      "Brightwater Outfitters 1",
      "Brightwater Outfitters 2",
      "Brightwater Outfitters 3",
    ]);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "northfield 44" },
    });
    expect(firstCells()).toEqual(["Northfield Market 44"]);
    fireEvent.click(
      screen.getByRole("button", { name: "Northfield Market 44" }),
    );
    const { store } = useViewStore.getState();
    expect(input.stores.find((s) => s.id === store?.id)?.name).toBe(
      "Northfield Market 44",
    );
  });
});
