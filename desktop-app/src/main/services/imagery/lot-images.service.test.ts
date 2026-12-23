import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  wayback: vi.fn(),
  coverage: vi.fn(),
  getSettings: vi.fn(),
  fetchWithResilience: vi.fn(),
}));
vi.mock("./wayback.service", () => ({ waybackLotHistory: mocks.wayback }));
vi.mock("./custom-imagery.service", () => ({
  customImageryCoverage: mocks.coverage,
}));
vi.mock("./tiles.service", () => ({ CAPTURE_RADIUS_M: 125 }));
vi.mock("../core/settings.service", () => ({ getSettings: mocks.getSettings }));
vi.mock("../core/cache.service", () => ({
  cached: (_k: string, _t: number, fetcher: () => Promise<unknown>) =>
    fetcher(),
}));
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetchWithResilience,
}));

import { archived } from "@shared/image-series.test-support";
import { bboxAround } from "@shared/imagery-naip";
import { hasNewSources, lotImages } from "./lot-images.service";

const [LAT, LON] = [40, -83];
const [minX, minY, maxX, maxY] = bboxAround(LAT, LON, 2_000);
const catalogue = {
  features: [
    {
      attributes: {
        OBJECTID: 7,
        Name: "m_1_030_20230521",
        State: "OH",
        agency: "USDA",
        vendor: "USDA",
        acquisition_date: Date.UTC(2023, 4, 21),
        resolution_value: 0.3,
        resolution_units: "METER",
      },
      geometry: {
        rings: [
          [
            [minX, minY],
            [maxX, minY],
            [maxX, maxY],
            [minX, maxY],
          ],
        ],
      },
    },
  ],
};
const entry = {
  url: "https://own.example.test/{z}/{x}/{y}",
  capturedAt: "2024-05-05",
  name: "Mine",
  sourceClass: "satellite",
  resolutionM: 0.3,
  licence: "contract",
  countingAllowed: true,
  addedAt: "2027-01-05T00:00:00.000Z",
};
const timeline = (...candidates: unknown[]): object => ({
  candidates,
  zoom: 20,
  truncated: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSettings.mockReturnValue({ datedImagery: [entry] });
  mocks.coverage.mockResolvedValue("ok");
  mocks.wayback.mockResolvedValue(timeline(archived("2022-02-02")));
  mocks.fetchWithResilience.mockImplementation(
    async () => new Response(JSON.stringify(catalogue)),
  );
});

describe("lotImages", () => {
  it("joins the archive, NAIP and the own images, newest first", async () => {
    const { candidates, pendingIds } = await lotImages(LAT, LON);
    expect(candidates.map((c) => [c.kind, c.capturedAt])).toEqual([
      ["custom", "2024-05-05"],
      ["naip", "2023-05-21"],
      ["esri-wayback", "2022-02-02"],
    ]);
    expect(pendingIds).toBeUndefined();
  });

  it("lists a flight once that Esri dates otherwise", async () => {
    mocks.wayback.mockResolvedValue(
      timeline(
        archived("2023-06-30", "USDA FSA"),
        archived("2021-06-30", "USDA FSA"),
      ),
    );
    const { candidates } = await lotImages(LAT, LON);
    expect(candidates.map((c) => c.capturedAt)).toEqual([
      "2024-05-05",
      "2023-05-21",
      "2021-06-30",
    ]);
  });

  it("goes on without a source that fails, but not without the archive", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    mocks.fetchWithResilience.mockImplementation(
      async () => new Response(JSON.stringify({ error: { code: 500 } })),
    );
    mocks.coverage.mockResolvedValue("unreachable");
    expect((await lotImages(LAT, LON)).candidates).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(2);
    mocks.wayback.mockRejectedValue(new Error("down"));
    await expect(lotImages(LAT, LON)).rejects.toThrow("down");
    warn.mockRestore();
  });

  it("names the sources a quick answer did not wait for", async () => {
    let answer: (r: Response) => void = () => undefined;
    mocks.fetchWithResilience.mockReturnValue(
      new Promise<Response>((resolve) => (answer = resolve)),
    );
    const quick = await lotImages(LAT, LON, { withinMs: 1 });
    expect(quick.pendingIds).toEqual(["naip"]);
    expect(quick.candidates).toHaveLength(2);
    const full = lotImages(LAT, LON);
    answer(new Response(JSON.stringify(catalogue)));
    expect((await full).candidates).toHaveLength(3);
    // Both waited for the one request.
    expect(mocks.fetchWithResilience).toHaveBeenCalledTimes(1);
  });
});

describe("hasNewSources", () => {
  it("is true for a store looked up before a source was added", () => {
    expect(hasNewSources("2027-01-04T00:00:00.000Z")).toBe(true);
    expect(hasNewSources("2027-01-06T00:00:00.000Z")).toBe(false);
    mocks.getSettings.mockReturnValue({});
    expect(hasNewSources("2027-01-04T00:00:00.000Z")).toBe(false);
    expect(hasNewSources("2026-12-01T00:00:00.000Z")).toBe(true);
  });
});
