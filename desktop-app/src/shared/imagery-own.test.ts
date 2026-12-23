import { describe, expect, it } from "vitest";
import { capturePrecision, sceneKey, sourceClassOf } from "./image-series";
import {
  DatedImagerySchema,
  ownEntryOf,
  ownImageCandidate,
  ownTileTemplate,
  type DatedImagery,
} from "./imagery-own";
import { SettingsSchema } from "./types";
import { ownImageHosts } from "./renderer-image-hosts";

const entry: DatedImagery = {
  url: "https://wms.example.test/?BBOX={bbox-epsg-3857}&TIME={time}",
  capturedAt: "2024-03-01",
  name: "County 2024",
  vendor: "Vexcel",
  sourceClass: "orthophoto",
  resolutionM: 0.15,
  licence: "CC BY 4.0",
  countingAllowed: true,
  addedAt: "2026-12-23T00:00:00.000Z",
};

describe("own dated images", () => {
  it("carry what the user stated", () => {
    const image = ownImageCandidate(entry, 40);
    expect(image).toMatchObject({
      kind: "custom",
      dateSource: "stated",
      publishedAt: null,
      zoom: 20,
      licence: "CC BY 4.0",
      own: { countingAllowed: true },
    });
    expect(sourceClassOf(image)).toBe("orthophoto");
    // The user states the day, so the first of a month is one.
    expect(capturePrecision(image)).toBe("day");
    expect(sceneKey(image)).toBe("2024-03-01|aerial-vendor");
  });

  it("are told apart by address and day", () => {
    const image = ownImageCandidate(entry, 40);
    expect(ownEntryOf(image, [{ ...entry, name: "New name" }])?.name).toBe(
      "New name",
    );
    expect(ownEntryOf(image, [{ ...entry, capturedAt: "2024-03-02" }])).toBe(
      null,
    );
    expect(ownEntryOf(image, undefined)).toBeNull();
  });

  it("fill their day into the address", () => {
    expect(ownTileTemplate(entry)).toContain("TIME=2024-03-01");
  });

  it("refuse an unsafe address, a day that is none and a missing licence", () => {
    const ok = (change: Partial<DatedImagery>): boolean =>
      DatedImagerySchema.safeParse({ ...entry, ...change }).success;
    expect(ok({})).toBe(true);
    expect(ok({ url: "http://a.example/{z}/{x}/{y}" })).toBe(false);
    expect(ok({ capturedAt: "2024-02-30" })).toBe(false);
    expect(ok({ capturedAt: "2024-99-99" })).toBe(false);
    expect(ok({ licence: " " })).toBe(false);
  });

  it("leave settings saved before them readable, and name their hosts", () => {
    const old = SettingsSchema.parse({
      customTileUrl: "https://tiles.example.test/{z}/{x}/{y}.png",
    });
    expect(old.datedImagery).toBeUndefined();
    expect(ownImageHosts({ ...old, datedImagery: [entry, entry] })).toEqual([
      "tiles.example.test",
      "wms.example.test",
    ]);
  });
});
