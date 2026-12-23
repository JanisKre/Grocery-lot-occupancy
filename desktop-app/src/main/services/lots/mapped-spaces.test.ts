import { describe, expect, it } from "vitest";
import { METRES_PER_DEGREE, metresPerDegreeLon } from "@shared/geo";
import { LotOutlineSchema, type LotOutline, type Polygon } from "@shared/types";
import { findLots, proposedOutline } from "./lot-finder";
import { countedSpaces, withCountedSpaces } from "./mapped-spaces";
import type { OsmArea, OsmSurroundings } from "./osm-areas";

const LAT = 40;
const LON = -83;
const at = (x: number, y: number): [number, number] => [
  LON + x / metresPerDegreeLon(LAT),
  LAT + y / METRES_PER_DEGREE,
];
const rect = (w: number, s: number, e: number, n: number): Polygon => ({
  type: "Polygon",
  coordinates: [[at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)]],
});

const building: OsmArea = {
  osm: "way/1",
  tags: { building: "retail" },
  geometry: rect(-40, -30, 40, 30),
};
/** 100 x 90 m = 9,000 m²: 300 spaces by area. */
const lot = (id: number, capacity?: string, south = -130): OsmArea => ({
  osm: `way/${id}`,
  tags: capacity ? { capacity } : {},
  geometry: rect(-50, south, 50, south + 90),
});
const outline = (
  parking: OsmArea[],
  spaces?: OsmSurroundings["spaces"],
): LotOutline => {
  const around = {
    parking,
    buildings: [building],
    shops: [],
    ...(spaces && { spaces }),
    retrievedOn: "2026-12-23",
  };
  return proposedOutline(findLots(around, LAT, LON), around)!;
};

describe("spaces OpenStreetMap states for a lot", () => {
  it("keeps both numbers with their origin, beside the area", () => {
    const found = outline(
      [lot(2, "280")],
      [
        { at: at(0, -100), count: 290 },
        { at: at(0, 200), count: 50 }, // another lot's
      ],
    );
    expect(found.mappedSpaces).toEqual([
      { origin: "capacity-tag", spaces: 280, date: "2026-12-23" },
      { origin: "counted", spaces: 290, date: "2026-12-23" },
    ]);
    expect(found.areaSqm).toBeCloseTo(9_000, -2);
    expect(LotOutlineSchema.parse(found)).toEqual(found);
  });

  it("drops what does not fit the area, a factor of two either way", () => {
    for (const [capacity, kept] of [
      ["140", false],
      ["160", true],
      ["580", true],
      ["620", false],
      ["yes", false],
      ["0", false],
    ] as const)
      expect([
        capacity,
        outline([lot(2, capacity)]).mappedSpaces != null,
      ]).toEqual([capacity, kept]);
    // Only the disabled spaces are drawn.
    expect(
      outline([lot(2)], [{ at: at(0, -100), count: 8 }]),
    ).not.toHaveProperty("mappedSpaces");
  });

  it("adds up the areas only if each states a number", () => {
    const back = (capacity?: string): OsmArea => lot(3, capacity, 40);
    expect(outline([lot(2, "280"), back("300")]).mappedSpaces).toMatchObject([
      { spaces: 580 },
    ]);
    expect(outline([lot(2, "280"), back()]).mappedSpaces).toBeUndefined();
  });

  it("counts inside a drawn outline, without the map's answer nothing", () => {
    const drawn: LotOutline = {
      polygon: rect(0, 0, 100, 90),
      areaSqm: 9_000,
      source: "manual",
      date: "2026-12-23",
      needsCheck: false,
    };
    expect(withCountedSpaces(drawn, null)).toBe(drawn);
    const spaces = [{ at: at(50, 50), count: 250 }];
    expect(countedSpaces(drawn, spaces)).toBe(250);
    expect(
      withCountedSpaces(drawn, {
        parking: [],
        buildings: [],
        shops: [],
        spaces,
        retrievedOn: "2026-12-20",
      }).mappedSpaces,
    ).toEqual([{ origin: "counted", spaces: 250, date: "2026-12-20" }]);
  });

  it("reads outlines saved before this existed", () => {
    const { mappedSpaces: _, ...old } = outline([lot(2, "280")]);
    expect(LotOutlineSchema.parse(old)).toEqual(old);
  });
});
