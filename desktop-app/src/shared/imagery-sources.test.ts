import { describe, expect, it } from "vitest";
import {
  CUSTOM_IMAGERY_LABEL,
  customImageryCandidate,
  fillTileTemplate,
  isPilotOnly,
  lat2tile,
  lon2tile,
  tileBboxEpsg3857,
} from "./imagery-sources";

describe("tile geometry", () => {
  it("computes Web Mercator tile bounds", () => {
    const [minX, minY, maxX, maxY] = tileBboxEpsg3857(0, 0, 0);
    expect(minX).toBeCloseTo(-20037508.34, 1);
    expect(maxY).toBeCloseTo(20037508.34, 1);
    expect(maxX).toBeCloseTo(20037508.34, 1);
    expect(minY).toBeCloseTo(-20037508.34, 1);
    const [a, , c] = tileBboxEpsg3857(19, 272008, 174991);
    // One z19 tile is ~76 m wide in Web Mercator units.
    expect(c - a).toBeCloseTo(76.437, 2);
  });

  it("finds the tile of a point (Cincinnati)", () => {
    const x = lon2tile(-84.512, 19);
    const y = lat2tile(39.1031, 19);
    const [minX, minY, maxX, maxY] = tileBboxEpsg3857(19, x, y);
    const R = 6378137;
    const px = (-84.512 * Math.PI * R) / 180;
    const py = R * Math.log(Math.tan(Math.PI / 4 + (39.1031 * Math.PI) / 360));
    expect(px).toBeGreaterThanOrEqual(minX);
    expect(px).toBeLessThan(maxX);
    expect(py).toBeGreaterThan(minY);
    expect(py).toBeLessThanOrEqual(maxY);
  });

  it("fills XYZ and WMS placeholders", () => {
    expect(fillTileTemplate("https://t.example/{z}/{x}/{y}", 19, 7, 8)).toBe(
      "https://t.example/19/7/8",
    );
    expect(
      fillTileTemplate("https://t.example/?b={bbox-epsg-3857}", 1, 0, 0),
    ).toBe(`https://t.example/?b=${tileBboxEpsg3857(1, 0, 0).join(",")}`);
  });
});

describe("custom imagery source", () => {
  it("carries what the user stated into the candidate", () => {
    expect(
      customImageryCandidate(
        { name: "Ohio OSIP", attribution: "State of Ohio", resolutionM: 0.15 },
        20,
      ),
    ).toMatchObject({
      kind: "custom",
      label: "Ohio OSIP",
      attribution: "State of Ohio",
      resolutionM: 0.15,
      capturedAt: null,
      publishedAt: null,
      dateSource: "none",
      zoom: 20,
    });
  });

  it("falls back to a generic label and unknown resolution", () => {
    expect(customImageryCandidate(undefined, 19)).toMatchObject({
      label: CUSTOM_IMAGERY_LABEL,
      attribution: "",
      resolutionM: null,
    });
  });
});

describe("isPilotOnly", () => {
  it("marks every Esri image and nothing else", () => {
    expect(isPilotOnly({ kind: "esri" })).toBe(true);
    expect(isPilotOnly({ kind: "esri-wayback" })).toBe(true);
    expect(isPilotOnly({ kind: "custom" })).toBe(false);
    expect(isPilotOnly({ kind: "synthetic" })).toBe(false);
  });
});
