// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { DatedImagery } from "@shared/imagery-own";
import type { Settings } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { ImagerySettings } from "./ImagerySettings";

const entry: DatedImagery = {
  url: "https://wms.example.test/{z}/{x}/{y}",
  capturedAt: "2024-05-05",
  name: "County survey",
  sourceClass: "orthophoto",
  resolutionM: 0.15,
  licence: "CC BY 4.0",
  countingAllowed: false,
  addedAt: "2026-12-23T00:00:00.000Z",
};

const settings = {
  imageryProvider: "esri",
  datedImagery: [entry],
} as unknown as Settings;
beforeEach(() => useSettingsStore.setState({ settings }));

const setup = (): ReturnType<typeof renderWithProviders> =>
  renderWithProviders(<ImagerySettings settings={settings} />, {
    api: { setSettings: async (s: unknown) => s } as never,
  });

describe("own dated images", () => {
  it("lists what was stated and removes an entry after asking", async () => {
    const { api } = setup();
    expect(screen.getByText(/shown only, not counted/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove County survey" }),
    );
    expect(api.setSettings).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove source" }),
    );
    await waitFor(() =>
      expect(api.setSettings).toHaveBeenCalledWith({ datedImagery: [] }),
    );
  });

  it("does not save an entry without day, kind and licence", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Add dated images" }));
    const url = screen.getAllByLabelText(/address/i).at(-1)!;
    fireEvent.change(url, {
      target: { value: "https://a.example.test/{z}/{x}/{y}" },
    });
    const save = screen
      .getAllByRole<HTMLButtonElement>("button", { name: "Save" })
      .at(-1)!;
    expect(save.disabled).toBe(true);
    // Counting must be switched on by the user.
    expect(
      screen
        .getByRole("checkbox", { name: /licence allows/ })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });
});
