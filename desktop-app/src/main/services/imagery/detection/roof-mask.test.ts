import { describe, expect, it } from "vitest";
import type { LonLat } from "@shared/boundary-geometry-utils";
import { METRES_PER_DEGREE, metresPerDegreeLon } from "@shared/geo";
import type { OsmArea, OsmSurroundings } from "../../lots/osm-areas";
import {
  buildingOverlay,
  isParkingDeck,
  maskingRoofs,
  roofAssignments,
} from "./roof-mask";

const LAT = 40;
const LON = -83;
const at = (x: number, y: number): LonLat => [
  LON + x / metresPerDegreeLon(LAT),
  LAT + y / METRES_PER_DEGREE,
];
const ring = (w: number, s: number, e: number, n: number): LonLat[] => [
  at(w, s),
  at(e, s),
  at(e, n),
  at(w, n),
  at(w, s),
];
const building = (
  id: number,
  coordinates: LonLat[][],
  tags: Record<string, string> = { building: "retail" },
): OsmArea => ({
  osm: `way/${id}`,
  tags,
  geometry: { type: "Polygon", coordinates },
});

const hall = building(1, [ring(0, 0, 40, 20)]);

describe("roof assignment", () => {
  it("finds points well inside a building, not those at its wall", () => {
    const { roofByPoint, areas } = roofAssignments(
      [at(10, 10), at(30, 12), at(20, -15), at(20, 0.5)],
      maskingRoofs([hall]),
    );
    expect(roofByPoint).toEqual([0, 0, -1, -1]);
    expect(areas[0]).toBeCloseTo(800, 0);
  });

  it("treats a courtyard as open ground", () => {
    const court = building(2, [ring(0, 0, 60, 60), ring(20, 20, 40, 40)]);
    const { roofByPoint } = roofAssignments(
      [at(30, 30), at(10, 10)],
      maskingRoofs([court]),
    );
    expect(roofByPoint).toEqual([-1, 0]);
  });

  it("never masks car parks", () => {
    expect(
      maskingRoofs([
        building(3, [ring(0, 0, 40, 40)], { building: "parking" }),
        building(4, [ring(0, 0, 40, 40)], {
          building: "retail",
          parking: "rooftop",
        }),
      ]),
    ).toEqual([]);
  });

  it("reads a packed roof as a parking deck, scattered fixtures not", () => {
    expect(isParkingDeck(40, 2_000)).toBe(true);
    expect(isParkingDeck(20, 10_000)).toBe(false);
    expect(isParkingDeck(5, 100)).toBe(false);
  });
});

describe("buildingOverlay", () => {
  const request = { lat: LAT, lon: LON, vehicles: [], radiusM: 250 };
  const around = (buildings: OsmArea[]): OsmSurroundings => ({
    parking: [],
    buildings,
    shops: [],
    retrievedOn: "2026-12-22",
  });

  it("says when OpenStreetMap did not answer", () => {
    expect(buildingOverlay(null, request)).toMatchObject({
      available: false,
      buildings: [],
    });
  });

  it("gives every building its role and leaves out distant ones", () => {
    const deck = building(2, [ring(100, 0, 140, 50)]);
    const garage = building(3, [ring(-60, 0, -20, 40)], {
      building: "parking",
    });
    const far = building(4, [ring(900, 0, 940, 40)]);
    const vehicles: LonLat[] = [];
    for (let x = 103; x < 140; x += 5)
      for (let y = 3; y < 50; y += 10) vehicles.push(at(x, y));
    const overlay = buildingOverlay(around([hall, deck, garage, far]), {
      ...request,
      vehicles,
    });
    expect(overlay.buildings.map((b) => b.role)).toEqual([
      "roof",
      "deck",
      "parking",
    ]);
  });
});
