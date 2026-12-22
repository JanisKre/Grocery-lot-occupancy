// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import type { BoundaryGeometry } from "@shared/types";
import { MapContainer } from "@renderer/components/map/leaflet-react";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { EditableOutline } from "./LotMap";

const square: BoundaryGeometry = {
  type: "Polygon",
  coordinates: [
    [
      [-83.001, 39.999],
      [-82.999, 39.999],
      [-82.999, 40.001],
      [-83.001, 40.001],
      [-83.001, 39.999],
    ],
  ],
};

async function mount(): Promise<ReturnType<typeof vi.fn>> {
  const onChange = vi.fn();
  renderWithProviders(
    <MapContainer center={[40, -83]} zoom={18} zoomAnimation={false}>
      <EditableOutline geometry={square} onChange={onChange} />
    </MapContainer>,
  );
  await screen.findByRole("button", { name: "Corner 1" });
  return onChange;
}

const lastRing = (onChange: ReturnType<typeof vi.fn>): number[][] =>
  onChange.mock.lastCall![0].coordinates[0];

describe("EditableOutline", () => {
  it("gives every corner its number", async () => {
    await mount();
    expect(
      screen
        .getAllByRole("button", { name: /^Corner/ })
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Corner 1", "Corner 2", "Corner 3", "Corner 4"]);
    expect(
      screen.getAllByRole("button", { name: "Add a corner here" }),
    ).toHaveLength(4);
  });

  it("moves a corner with the arrow keys, farther with Shift", async () => {
    const onChange = await mount();
    const corner = screen.getByRole("button", { name: "Corner 2" });
    corner.focus();
    fireEvent.keyDown(corner, { key: "ArrowRight" });
    const [first, moved, ...rest] = lastRing(onChange);
    expect(first).toEqual(square.coordinates[0][0]);
    expect(rest).toEqual(square.coordinates[0].slice(2));
    expect(moved[0]).toBeGreaterThan(-82.999);
    expect(moved[1]).toBeCloseTo(39.999, 9);
    const step = moved[0] + 82.999;

    fireEvent.keyDown(corner, { key: "ArrowDown", shiftKey: true });
    const south = 39.999 - lastRing(onChange)[1][1];
    expect(south).toBeGreaterThan(5 * step);
    expect(document.activeElement).toBe(corner);
  });

  it("takes a move back that would make the outline cross itself", async () => {
    const onChange = await mount();
    const corner = screen.getByRole("button", { name: "Corner 2" });
    corner.focus();
    for (let i = 0; i < 40; i++)
      fireEvent.keyDown(document.activeElement!, {
        key: "ArrowUp",
        shiftKey: true,
      });
    for (const [, lat] of lastRing(onChange).slice(1, 2))
      expect(lat).toBeLessThanOrEqual(40.0011);
    await act(async () => undefined);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Corner 2");
  });

  it("adds a corner between two with Enter", async () => {
    const onChange = await mount();
    const [between] = screen.getAllByRole("button", {
      name: "Add a corner here",
    });
    between.focus();
    fireEvent.keyDown(between, { key: "Enter" });
    expect(lastRing(onChange)).toHaveLength(6);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Corner 2");
  });

  it("removes a corner with Delete, down to three", async () => {
    const onChange = await mount();
    screen.getByRole("button", { name: "Corner 4" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "Delete" });
    expect(lastRing(onChange)).toHaveLength(4);
    await act(async () => undefined);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Corner 3");
    fireEvent.keyDown(document.activeElement!, { key: "Delete" });
    expect(lastRing(onChange)).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: /^Corner/ })).toHaveLength(3);
  });
});
