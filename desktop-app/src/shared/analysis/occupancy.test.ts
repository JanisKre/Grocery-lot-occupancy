import { describe, expect, it } from "vitest";
import { archived, counted } from "../image-series.test-support";
import type { Store } from "../types";
import { imageExclusion, ownFillExclusion } from "./admissibility";
import { storeOccupancy } from "./occupancy";

const store: Store = {
  id: "s1",
  name: "Kroger",
  chain: "Kroger",
  ticker: "KR",
  state: "OH",
  lat: 39,
  lon: -84,
  source: "manual",
  addedAt: "2026-12-01T00:00:00Z",
};

describe("storeOccupancy", () => {
  it("gives the newest and the typical fill of the usable images", () => {
    // 3,000 m² are 100 spaces.
    const scenes = [
      counted(archived("2021-05-10"), [0, 40, 0]),
      counted(archived("2023-05-10"), [0, 120, 0]),
      counted(archived("2022-05-10"), [0, 50, 0]),
      counted(archived("2024-05-10"), [0, 90, 0], { roofMask: null }),
      counted(archived("2020-05-10"), [], { status: "failed" }),
    ];
    expect(storeOccupancy(store, scenes)).toEqual({
      storeId: "s1",
      capacity: null,
      images: 5,
      counted: 4,
      failed: 1,
      usable: 3,
      awaitsMap: true,
      withoutBuildings: 1,
      vehicles: 300,
      leftOut: null,
      fillImages: 3,
      toConfirm: 0,
      latest: { capturedAt: "2023-05-10", count: 120, fill: 120 },
      typicalFill: 50,
    });
  });

  it("shows a fill of its own that enters no figure, and says why", () => {
    const scenes = [counted(archived("2023-05-10"), [0, 40, 0])];
    const lot = {
      polygon: { type: "Polygon" as const, coordinates: [] },
      areaSqm: 3_000,
      source: "osm" as const,
      date: "2026-12-22",
      needsCheck: false,
      mayBeShared: ["other-store" as const],
    };
    const cases = [
      ["shared-lot", { ...store, ownLot: false }, undefined],
      ["lot-unanswered", { ...store, lot }, undefined],
      ["no-quarters", store, []],
    ] as const;
    for (const [leftOut, of, ends] of cases) {
      const fill = storeOccupancy(of, scenes, undefined, ends);
      expect(fill).toMatchObject({ usable: 0, leftOut, fillImages: 1 });
      expect(fill.typicalFill).toBe(40);
      expect(imageExclusion(scenes[0], of, undefined, ends)).toBe(leftOut);
      expect(ownFillExclusion(scenes[0], of, undefined, ends)).toBeNull();
    }
  });

  it("shows the vehicles of an estimated area and nothing else", () => {
    const estimated: Store = {
      ...store,
      lot: {
        polygon: { type: "Polygon", coordinates: [] },
        areaSqm: 3_000,
        source: "estimated",
        date: "2026-12-22",
        needsCheck: true,
      },
    };
    const scenes = [
      counted(archived("2023-05-10"), [0, 40, 0], {
        outline: { kind: "estimated" },
      }),
    ];
    expect(storeOccupancy(estimated, scenes)).toMatchObject({
      counted: 1,
      vehicles: 40,
      capacity: null,
      usable: 0,
      toConfirm: 0,
      leftOut: "lot-estimated",
      fillImages: 0,
      latest: null,
      typicalFill: null,
    });
  });

  it("leaves out what the chain's quarters leave out", () => {
    const scenes = [
      counted(archived("2023-05-10"), [0, 120, 0]),
      counted(archived("2023-08-10"), [0, 40, 0]),
    ];
    const ends = ["2023-03-31", "2023-06-30"];
    expect(storeOccupancy(store, scenes, undefined, ends)).toMatchObject({
      images: 2,
      usable: 1,
      latest: { capturedAt: "2023-05-10" },
      typicalFill: 120,
    });
  });

  it("says how many images wait for a person", () => {
    const maybe = { absence: "store-maybe-absent" as const };
    const scenes = [
      counted(archived("2023-05-10"), [0, 50, 0]),
      counted(archived("2011-05-10"), [0, 0, 0], maybe),
      counted(archived("2010-05-10"), [0, 0, 0], { absence: "store-absent" }),
    ];
    // Also where the lot is shared: its own fill needs the answer too.
    for (const ownLot of [true, false])
      expect(storeOccupancy({ ...store, ownLot }, scenes)).toMatchObject({
        usable: ownLot ? 1 : 0,
        fillImages: 1,
        toConfirm: 1,
      });
  });

  it("has no figure without images, never 0", () => {
    expect(storeOccupancy(store, [])).toMatchObject({
      latest: null,
      typicalFill: null,
      usable: 0,
    });
  });
});
