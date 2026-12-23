import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  coverage: vi.fn(),
  metadata: vi.fn(),
}));
vi.mock("../core/settings.service", () => ({ getSettings: mocks.getSettings }));
vi.mock("../core/cache.service", () => ({
  cacheKeyFragment: (v: string) => v.length.toString(16),
}));
vi.mock("./custom-imagery.service", () => ({
  customImageryCoverage: mocks.coverage,
}));
vi.mock("./imagery-metadata.service", () => ({
  getEsriImageryMetadata: mocks.metadata,
}));

import { emptyImageryMetadata } from "@shared/imagery-metadata";
import { ownImageCandidate, type DatedImagery } from "@shared/imagery-own";
import { customImageryCandidate } from "@shared/imagery-sources";
import {
  selectImageryForView,
  tileSourceForCandidate,
} from "./imagery-source.service";

const TEMPLATE = "https://tiles.example.test/{z}/{x}/{y}.jpg";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSettings.mockReturnValue({});
  mocks.metadata.mockResolvedValue({
    ...emptyImageryMetadata("esri", 19),
    available: true,
    capturedAt: "2025-04-01",
    source: "Vantor",
    collection: "Vivid",
    resolutionM: 0.3,
  });
});

describe("selectImageryForView", () => {
  it("shows Esri with its date and source, but no publication date", async () => {
    const { image } = await selectImageryForView(40, -83, 19);
    expect(image).toMatchObject({
      id: "esri:z19",
      label: "Esri World Imagery (Vivid)",
      capturedAt: "2025-04-01",
      publishedAt: null,
      attribution: "© Esri World Imagery, Vantor",
    });
    expect(mocks.coverage).not.toHaveBeenCalled();
  });

  it("shows the own source where it has an image", async () => {
    mocks.getSettings.mockReturnValue({
      customTileUrl: TEMPLATE,
      customImagery: { name: "County 2025" },
    });
    mocks.coverage.mockResolvedValue("ok");
    const selection = await selectImageryForView(40, -83, 19);
    expect(selection.image).toMatchObject({
      kind: "custom",
      label: "County 2025",
    });
    expect(selection.fallbackFrom).toBeUndefined();
  });

  it("falls back to Esri elsewhere and says why", async () => {
    mocks.getSettings.mockReturnValue({ customTileUrl: TEMPLATE });
    mocks.coverage.mockResolvedValue("blank");
    const selection = await selectImageryForView(40, -83, 19);
    expect(selection.image.kind).toBe("esri");
    expect(selection.fallbackFrom?.gap).toBe("blank");
  });
});

describe("own dated images", () => {
  const entry: DatedImagery = {
    url: "https://wms.example.test/?B={bbox-epsg-3857}&T={time}",
    capturedAt: "2024-05-05",
    name: "Mine",
    sourceClass: "orthophoto",
    resolutionM: 0.15,
    licence: "contract",
    countingAllowed: true,
    addedAt: "2026-12-23T00:00:00.000Z",
  };
  const image = ownImageCandidate(entry, 40);

  it("are fetched like the own source, with their day", () => {
    mocks.getSettings.mockReturnValue({ datedImagery: [entry] });
    const source = tileSourceForCandidate(image);
    expect(source).toMatchObject({ userConfigured: true, strict: true });
    expect(source.url(20, 1, 1)).toContain("T=2024-05-05");
  });

  it("are not counted without a licence for it, whatever the image says", () => {
    mocks.getSettings.mockReturnValue({
      datedImagery: [{ ...entry, countingAllowed: false }],
    });
    expect(() => tileSourceForCandidate(image)).toThrow(/not allowed/);
  });

  it("have no tiles once their entry is gone", () => {
    expect(() => tileSourceForCandidate(image)).toThrow(/no tiles/);
  });
});

describe("tileSourceForCandidate", () => {
  it("fetches the own source with its guards and its own cache entries", () => {
    mocks.getSettings.mockReturnValue({ customTileUrl: TEMPLATE });
    const source = tileSourceForCandidate(customImageryCandidate({}, 20));
    expect(source.userConfigured).toBe(true);
    expect(source.cacheId).toMatch(/^custom:/);
    expect(source.url(3, 2, 1)).toBe("https://tiles.example.test/3/1/2.jpg");
  });

  it("never serves Esri tiles for an own source that is gone", () => {
    expect(() =>
      tileSourceForCandidate(customImageryCandidate({}, 20)),
    ).toThrow(/no tiles/);
  });
});
