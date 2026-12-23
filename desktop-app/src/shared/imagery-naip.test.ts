import { describe, expect, it } from "vitest";
import {
  bboxAround,
  buildNaipCatalogueUrl,
  buildNaipExportUrl,
  naipTileTemplate,
  parseNaipCatalogue,
} from "./imagery-naip";
import {
  fillTileTemplate,
  ImageryCandidateSchema,
  type ImageryCandidate,
} from "./imagery-sources";

const [LAT, LON] = [40.08, -82.97];
const BBOX = bboxAround(LAT, LON, 125);

/** A catalogue record in the form the service answered on 23 December 2026. */
function record(over: Record<string, unknown> = {}, marginM = 3_000): unknown {
  const [minX, minY, maxX, maxY] = bboxAround(LAT, LON, marginM);
  return {
    attributes: {
      OBJECTID: 147597,
      Name: "m_4008257_nw_17_030_20230521",
      State: "OH",
      agency: "USDA",
      vendor: "USDA-FSA-APFO",
      acquisition_date: Date.UTC(2023, 4, 21),
      resolution_value: 0.3,
      resolution_units: "METER",
      ...over,
    },
    geometry: {
      rings: [
        [
          [minX, minY],
          [maxX, minY],
          [maxX, maxY],
          [minX, maxY],
          [minX, minY],
        ],
      ],
    },
  };
}
const parse = (...features: unknown[]): ImageryCandidate[] =>
  parseNaipCatalogue({ features }, BBOX, LAT);

describe("parseNaipCatalogue", () => {
  it("describes one flight with day, resolution and terms", () => {
    const [image] = parse(record());
    expect(ImageryCandidateSchema.parse(image)).toEqual(image);
    expect(image).toMatchObject({
      id: "naip:m_4008257_nw_17_030_20230521",
      kind: "naip",
      capturedAt: "2023-05-21",
      dateSource: "usgs-catalogue",
      publishedAt: null,
      resolutionM: 0.3,
      zoom: 19,
      licence: "Public domain (USGS/USDA)",
      naip: { objectId: 147597, state: "OH" },
    });
  });

  it("leaves out images that show only a part of the lot", () => {
    expect(parse(record({}, 100))).toEqual([]);
  });

  it("leaves out images without day or resolution, and other surveys", () => {
    expect(
      parse(
        record({ acquisition_date: null }),
        record({ resolution_value: null }),
        record({ resolution_units: "FOOT" }),
        record({ agency: "USGS" }),
        record({ Name: "x' OR 1=1" }),
      ),
    ).toEqual([]);
  });

  it("keeps one image per day, the finest, and the newest first", () => {
    const images = parse(
      record({ Name: "old", acquisition_date: Date.UTC(2021, 5, 2) }),
      record({ Name: "coarse", resolution_value: 0.6 }),
      record({ Name: "fine" }),
    );
    expect(images.map((i) => i.naip!.name)).toEqual(["fine", "old"]);
  });

  it("does not take the service's error for an empty catalogue", () => {
    expect(() =>
      parseNaipCatalogue({ error: { code: 500 } }, BBOX, LAT),
    ).toThrow();
  });
});

describe("requests to the service", () => {
  const image = parse(record())[0].naip!;

  it("asks for single images around the place", () => {
    const { searchParams } = new URL(buildNaipCatalogueUrl(BBOX));
    expect(searchParams.get("where")).toBe("Category=1");
    expect(searchParams.get("geometry")!.split(",")).toHaveLength(4);
  });

  it("locks the picture to one image, by number and name", () => {
    const { searchParams } = new URL(
      buildNaipExportUrl(image, [0, 1, 2, 3], [512, 256]),
    );
    expect(searchParams.get("bbox")).toBe("0,1,2,3");
    expect(searchParams.get("size")).toBe("512,256");
    expect(JSON.parse(searchParams.get("mosaicRule")!)).toEqual({
      mosaicMethod: "esriMosaicLockRaster",
      lockRasterIds: [147597],
      where: "Name='m_4008257_nw_17_030_20230521'",
    });
  });

  it("has no placeholder left once a map fills in the tile", () => {
    expect(fillTileTemplate(naipTileTemplate(image), 19, 1, 1)).not.toMatch(
      /[{}]/,
    );
  });
});
