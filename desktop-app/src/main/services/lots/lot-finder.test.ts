import { describe, expect, it } from "vitest";
import { geometryAreaSqm } from "@shared/boundary-geometry-utils";
import { METRES_PER_DEGREE, metresPerDegreeLon } from "@shared/geo";
import type { Polygon } from "@shared/types";
import { contains, gapM, outlineProblem, ringCentroid } from "./geometry";
import {
  estimatedOutline,
  estimatedWithoutMap,
  findLots,
  proposedOutline,
} from "./lot-finder";
import type { OsmArea, OsmSurroundings } from "./osm-areas";

const LAT = 40;
const LON = -83;

/** A rectangle in metres east and north of the store. */
function rect(w: number, s: number, e: number, n: number): Polygon {
  const at = (x: number, y: number): [number, number] => [
    LON + x / metresPerDegreeLon(LAT),
    LAT + y / METRES_PER_DEGREE,
  ];
  return {
    type: "Polygon",
    coordinates: [[at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)]],
  };
}

const area = (
  id: number,
  geometry: Polygon,
  tags: Record<string, string> = {},
): OsmArea => ({ osm: `way/${id}`, tags, geometry });

const store = area(1, rect(-40, -30, 40, 30), { building: "retail" });
const around = (
  parking: OsmArea[],
  buildings: OsmArea[] = [store],
  shops: OsmSurroundings["shops"] = [],
): OsmSurroundings => ({
  parking,
  buildings,
  shops,
  retrievedOn: "2026-12-22",
});

describe("findLots", () => {
  it("suggests the areas next to the store's building, nearest first", () => {
    const found = findLots(
      around([
        area(10, rect(-60, 80, 60, 140)),
        area(11, rect(-60, -130, 60, -40)),
        area(12, rect(-60, 38, 60, 60)),
      ]),
      LAT,
      LON,
    );
    expect(found.building).toEqual(store.geometry);
    expect(found.candidates.map((c) => [c.osm, c.suggested])).toEqual([
      ["way/12", true],
      ["way/11", true],
      ["way/10", false],
    ]);
    expect(found.candidates[0].distanceM).toBeCloseTo(38, 0);
    const outline = proposedOutline(found, around([]))!;
    expect(outline).toMatchObject({
      source: "osm",
      needsCheck: true,
      osm: ["way/12", "way/11"],
      polygon: { type: "MultiPolygon" },
    });
    expect(outline.areaSqm).toBeCloseTo(120 * 22 + 120 * 90, -2);
  });

  it("cuts buildings out of a parking area", () => {
    const kiosk = area(2, rect(0, -90, 10, -80), { building: "kiosk" });
    const [lot] = findLots(
      around([area(11, rect(-50, -130, 50, -30))], [store, kiosk]),
      LAT,
      LON,
    ).candidates;
    expect(lot.polygon.coordinates).toHaveLength(2);
    expect(lot.areaSqm).toBeCloseTo(100 * 100 - 100, -2);
  });

  it("leaves out garages and areas far away", () => {
    const found = findLots(
      around([
        area(20, rect(45, 0, 90, 40), { parking: "multi-storey" }),
        area(21, rect(400, 0, 500, 100)),
      ]),
      LAT,
      LON,
    );
    expect(found.candidates).toEqual([]);
    expect(proposedOutline(found, around([]))).toBeNull();
  });

  it("proposes nothing without a building of the store", () => {
    const far = area(3, rect(200, 0, 240, 40), { building: "yes" });
    const found = findLots(
      around([area(11, rect(-50, -130, 50, -30))], [far]),
      LAT,
      LON,
    );
    expect(found.building).toBeNull();
    expect(found.candidates).toHaveLength(1);
    expect(found.candidates[0].suggested).toBe(false);
  });

  it("takes the nearest building when the point lies beside it", () => {
    const beside = area(4, rect(5, 5, 45, 45), { building: "retail" });
    expect(findLots(around([], [beside]), LAT, LON).building).toEqual(
      beside.geometry,
    );
  });
});

describe("a lot that may serve other shops too", () => {
  // The store's building measures 4,800 m².
  const front = area(11, rect(-60, -130, 60, -40));
  const signs = (surroundings: OsmSurroundings): string[] =>
    findLots(surroundings, LAT, LON).mayBeShared;

  it("is one with other large buildings at it, not a kiosk or a canopy", () => {
    const row = rect(65, -130, 95, -80);
    expect(signs(around([front]))).toEqual([]);
    const shops = area(2, row, { building: "retail" });
    expect(signs(around([front], [store, shops]))).toEqual(["other-buildings"]);
    const canopy = area(2, row, { building: "roof" });
    const kiosk = area(3, rect(65, -70, 75, -60), { building: "kiosk" });
    expect(signs(around([front], [store, canopy, kiosk]))).toEqual([]);
  });

  it("is one larger than the largest formats have", () => {
    // 900 spaces, 1,000 and 1,600: whatever the size of the building.
    for (const [south, expected] of [
      [-130, []],
      [-140, []],
      [-200, ["too-large"]],
    ] as const) {
      const lot = area(11, rect(-150, south, 150, -40));
      expect(signs(around([lot]))).toEqual(expected);
    }
  });

  it("is one of a building with several shops: the nearest area is proposed", () => {
    const place = (x: number): [number, number] =>
      ringCentroid(rect(x, 0, x + 1, 1).coordinates[0]);
    const back = area(12, rect(-60, 38, 60, 60));
    const found = findLots(
      around([front, back], [store], [place(-20), place(0), place(20)]),
      LAT,
      LON,
    );
    expect(found.mayBeShared).toEqual(["shops-in-building"]);
    expect(
      found.candidates.filter((c) => c.suggested).map((c) => c.osm),
    ).toEqual(["way/12"]);
    expect(proposedOutline(found, around([]))).toMatchObject({
      osm: ["way/12"],
      mayBeShared: ["shops-in-building"],
    });
    // The store and a counter inside it.
    expect(signs(around([front], [store], [place(0), place(9)]))).toEqual([]);
  });

  it("is one where another store of the list stands", () => {
    const at = (x: number, y: number): [number, number] =>
      ringCentroid(rect(x, y, x + 1, y + 1).coordinates[0]);
    const flagged = (
      other: [number, number],
      buildings: OsmArea[] = [store],
    ): boolean =>
      findLots(around([front], buildings), LAT, LON, [
        other,
      ]).mayBeShared.includes("other-store");
    expect(flagged(at(0, -100))).toBe(true); // on the lot
    expect(flagged(at(70, -100))).toBe(true); // 10 m from it
    expect(flagged(at(90, -100))).toBe(false); // 30 m
    // A point in the middle of a building stands for the whole building.
    const shop = area(2, rect(70, -120, 110, -80), { building: "retail" });
    expect(flagged(at(90, -100), [store, shop])).toBe(true);
    const farther = area(2, rect(80, -120, 110, -80), { building: "retail" });
    expect(flagged(at(90, -100), [store, farther])).toBe(false);
    // Under one roof with the store.
    expect(flagged(at(20, 10))).toBe(true);
  });

  it("does not take the area in front of the neighbour's building", () => {
    const neighbour = area(2, rect(60, -30, 140, 30), { building: "retail" });
    const theirs = area(12, rect(45, -130, 140, -40));
    const ours = area(11, rect(-60, -130, 40, -40));
    const found = findLots(
      around([theirs, ours], [store, neighbour]),
      LAT,
      LON,
    );
    expect(
      found.candidates.map((c) => [c.osm, c.adjoinsStore, c.suggested]),
    ).toEqual([
      ["way/11", true, true],
      ["way/12", true, false],
    ]);
  });
});

describe("estimatedOutline", () => {
  const holds = (
    outline: ReturnType<typeof estimatedOutline>,
    x: number,
    y: number,
  ): boolean =>
    contains(outline!.polygon, rect(x, y, x + 1, y + 1).coordinates[0][0]);

  it("takes the ground around the building, less buildings", () => {
    const kiosk = area(3, rect(60, 0, 70, 10), { building: "kiosk" });
    const found = estimatedOutline(around([], [store, kiosk]), LAT, LON);
    expect(found).toMatchObject({
      source: "estimated",
      needsCheck: true,
      date: "2026-12-22",
    });
    expect(found).not.toHaveProperty("osm");
    // 80 m around 80 x 60 m, less the building itself and the kiosk.
    const circle = Math.PI * 80 ** 2;
    const strips = 2 * 80 * (80 + 60);
    const expected = circle + strips - 100;
    expect(found!.areaSqm / expected).toBeGreaterThan(0.97);
    expect(found!.areaSqm / expected).toBeLessThan(1.001);
    expect(holds(found, 0, 100)).toBe(true);
    expect(holds(found, 0, 0)).toBe(false);
    expect(holds(found, 65, 5)).toBe(false);
    expect(holds(found, 0, 112)).toBe(false);
  });

  it("stops half way to another large building, or at a common wall", () => {
    const apart = area(2, rect(100, -30, 180, 30), { building: "retail" });
    const wall = area(3, rect(-120, -30, -40, 30), { building: "retail" });
    const found = estimatedOutline(around([], [store, apart, wall]), LAT, LON);
    expect(holds(found, 65, 0)).toBe(true);
    expect(holds(found, 75, 0)).toBe(false);
    expect(holds(found, -38, 60)).toBe(true);
    expect(holds(found, -45, 60)).toBe(false);
    expect(found!.mayBeShared).toEqual(["other-buildings"]);
  });

  it("goes by the store's point where its building is not mapped", () => {
    const found = estimatedOutline(around([], []), LAT, LON);
    expect(found!.areaSqm / (Math.PI * 80 ** 2)).toBeCloseTo(1, 1);
  });

  it("says why, and is a circle while no map answers", () => {
    const mapped = estimatedOutline(around([]), LAT, LON);
    expect(mapped!.estimateReason).toBe("not-mapped");
    const silent = estimatedWithoutMap(LAT, LON, "2026-12-22");
    expect(silent).toMatchObject({
      source: "estimated",
      estimateReason: "no-map-answer",
      needsCheck: true,
    });
    expect(holds(silent, 0, 0)).toBe(true);
    expect(silent!.areaSqm / (Math.PI * 80 ** 2)).toBeCloseTo(1, 1);
  });

  it("reaches less far around a very large building, or gives up", () => {
    const mall = area(4, rect(-150, -100, 150, 100), { building: "retail" });
    const found = estimatedOutline(around([], [mall]), LAT, LON);
    expect(found!.areaSqm).toBeLessThanOrEqual(75_000);
    expect(holds(found, 0, 150)).toBe(true);
    expect(holds(found, 0, 170)).toBe(false);
    const city = area(5, rect(-900, -900, 900, 900), { building: "yes" });
    expect(estimatedOutline(around([], [city]), LAT, LON)).toBeNull();
  });
});

describe("geometry", () => {
  it("measures gaps, centres and holes", () => {
    expect(gapM(rect(0, 0, 10, 10), rect(16, 0, 20, 10))).toBeCloseTo(6, 1);
    expect(gapM(rect(0, 0, 10, 10), rect(2, 2, 4, 4))).toBe(0);
    const [lon, lat] = ringCentroid(rect(-10, -10, 10, 10).coordinates[0]);
    expect(lon).toBeCloseTo(LON, 7);
    expect(lat).toBeCloseTo(LAT, 7);
    const holed: Polygon = {
      type: "Polygon",
      coordinates: [
        ...rect(-50, -50, 50, 50).coordinates,
        ...rect(-5, -5, 5, 5).coordinates,
      ],
    };
    expect(contains(holed, [LON, LAT])).toBe(false);
    expect(geometryAreaSqm(holed)).toBeCloseTo(9_900, -2);
  });

  it("says why a drawn outline cannot be used", () => {
    expect(outlineProblem(rect(0, 0, 50, 50))).toBeNull();
    expect(outlineProblem(rect(0, 0, 1, 1))).toMatch(/too small/);
    const [a, b, c, d] = rect(0, 0, 50, 50).coordinates[0];
    expect(
      outlineProblem({ type: "Polygon", coordinates: [[a, c, b, d, a]] }),
    ).toMatch(/crosses itself/);
    expect(
      outlineProblem({ type: "Polygon", coordinates: [[a, b, c, d]] }),
    ).toMatch(/not closed/);
  });
});
