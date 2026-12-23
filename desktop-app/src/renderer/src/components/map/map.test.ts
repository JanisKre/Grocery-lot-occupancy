import type L from "leaflet";
import { describe, expect, it } from "vitest";
import type { BoundaryGeometry, Settings } from "@shared/types";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { fillColor } from "@renderer/lib/fillScale";
import { aerialLayer, escapeHtml, imageLayer } from "./baseLayers";
import { boundsOf, joinAreas, readPolygon, toLatLngs } from "./geometry";

const square = (x: number): BoundaryGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [x, 0],
      [x + 1, 0],
      [x + 1, 1],
      [x, 0],
    ],
  ],
});
const custom = {
  imageryProvider: "custom",
  customTileUrl: "https://tiles.example.com/{z}/{x}/{y}.jpg",
  customImagery: { attribution: "<b>© Me</b>" },
} as Settings;
const image = (change: Partial<ImageryCandidate>): ImageryCandidate =>
  ({
    id: "x",
    kind: "esri",
    zoom: 19,
    attribution: "© Esri",
    ...change,
  }) as ImageryCandidate;

describe("base layers", () => {
  it("takes the own tile source and escapes what it says about itself", () => {
    expect(aerialLayer(custom)).toMatchObject({
      url: custom.customTileUrl,
      attribution: "&lt;b&gt;© Me&lt;/b&gt;",
    });
    expect(aerialLayer(null).url).toMatch(
      /^https:\/\/[^/]*arcgisonline\.com\//,
    );
    expect(escapeHtml(`"'&`)).toBe("&quot;&#39;&amp;");
  });

  it("shows an image as it was counted, and none for the example", () => {
    expect(imageLayer(image({ kind: "synthetic" }), null)).toBeNull();
    expect(
      imageLayer(
        image({
          kind: "esri-wayback",
          zoom: 20,
          wayback: { release: 13161 } as never,
        }),
        custom,
      ),
    ).toMatchObject({
      url: expect.stringContaining("13161"),
      attribution: "© Esri",
      maxNativeZoom: 20,
    });
  });
});

describe("outlines on the map", () => {
  it("joins several areas and frames them", () => {
    expect(joinAreas([])).toBeNull();
    expect(joinAreas([square(0)])).toEqual(square(0));
    expect(joinAreas([square(0), square(5)])?.type).toBe("MultiPolygon");
    expect(boundsOf([square(0), square(5)])).toEqual([
      [0, 0],
      [1, 6],
    ]);
  });

  it("reads a drawn polygon back as it was", () => {
    const layer = (latLngs: unknown): L.Layer =>
      ({ getLatLngs: () => latLngs }) as unknown as L.Layer;
    const points = (geometry: BoundaryGeometry): unknown =>
      toLatLngs(geometry).map((part) =>
        part.map((ring) =>
          ring.slice(0, -1).map(([lat, lng]) => ({ lat, lng })),
        ),
      );
    const two = joinAreas([square(0), square(5)])!;
    expect(readPolygon(layer(points(two)))).toEqual(two);
    expect(readPolygon(layer((points(square(0)) as unknown[])[0]))).toEqual(
      square(0),
    );
    expect(readPolygon(layer([]))).toBeNull();
    expect(readPolygon({} as L.Layer)).toBeNull();
  });
});

describe("fillColor", () => {
  it("has four steps, an overfull lot in the last, and none without a value", () => {
    expect([0, 24.4, 24.5, 74, 75, 130].map(fillColor)).toEqual([
      "var(--fill-1)",
      "var(--fill-1)",
      "var(--fill-2)",
      "var(--fill-3)",
      "var(--fill-4)",
      "var(--fill-4)",
    ]);
    expect(fillColor(null)).toBeNull();
  });
});
