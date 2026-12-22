// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { PriceSeriesInfo, Provenance } from "@shared/types";
import i18n from "@renderer/i18n";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ProvenanceStrip } from "./ProvenanceStrip";

const provenance = (change: Partial<Provenance>): Provenance =>
  ({
    synthetic: false,
    sources: [],
    limitations: [],
    excluded: {},
    capturedFrom: "2020-01-01",
    capturedTo: "2026-01-01",
    publicationLagDays: null,
    detector: "synthetic",
    threshold: 0.3,
    sqmPerSpace: 30,
    market: null,
    ...change,
  }) as unknown as Provenance;
const prices = {
  sourceName: "Synthetic example",
  to: "2026-01-01",
} as unknown as PriceSeriesInfo;

describe("ProvenanceStrip", () => {
  it("names the example's detector and prices in the user's language", async () => {
    const { container } = renderWithProviders(
      <ProvenanceStrip
        provenance={provenance({ synthetic: true })}
        prices={prices}
      />,
    );
    expect(container.textContent).toContain("none, the counts are invented");
    await act(() => i18n.changeLanguage("de"));
    expect(container.textContent).toContain("keine, die Zahlen sind erfunden");
    expect(container.textContent).toContain("Synthetisches Beispiel");
    expect(container.textContent).not.toMatch(/synthetic/i);
    await act(() => i18n.changeLanguage("en"));
  });

  it("names a real detector with its threshold", () => {
    const { container } = renderWithProviders(
      <ProvenanceStrip provenance={provenance({ detector: "yolo-x" })} />,
    );
    expect(container.textContent).toContain("yolo-x · threshold 0.3");
  });
});
