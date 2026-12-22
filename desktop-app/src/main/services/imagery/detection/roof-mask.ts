import {
  MAX_BUILDING_OVERLAY_BUILDINGS,
  type BuildingOverlay,
  type BuildingOverlayBuilding,
  type BuildingOverlayRequest,
} from "@shared/building-overlay";
import { polygonParts, type LonLat } from "@shared/boundary-geometry-utils";
import { degreesAround } from "@shared/geo";
import {
  distanceToRingM,
  ringAreaSqm,
  ringContains,
} from "../../lots/geometry";
import {
  OSM_ATTRIBUTION,
  type OsmArea,
  type OsmSurroundings,
  type OsmTags,
} from "../../lots/osm-areas";

/**
 * Roof masking for vehicle detections.
 *
 * Cars do not stand on roofs. On aerial images, though, the detector reads
 * solar panels, vents and other roof fixtures as vehicles. Detections whose
 * centre lies on a building OpenStreetMap has mapped are therefore dropped,
 * conservatively:
 * - only when the centre lies at least `ROOF_INSET_M` inside the footprint:
 *   footprints and images are never perfectly registered, and cars parked
 *   along a wall must survive an offset of a metre or two;
 * - never on car parks and parking decks, where the vehicles are real.
 * Without footprints nothing is removed, and the image then does not enter
 * a quarterly figure (shared/analysis/admissibility.ts).
 */

/** Minimum distance inside a footprint before a detection is on the roof. */
export const ROOF_INSET_M = 2;

/**
 * A roof carrying at least this many detections, at no more than
 * `DECK_MAX_SQM_PER_VEHICLE` of roof each, is a parking deck the map does
 * not name as one. Roof fixtures are a handful of scattered detections; a
 * deck is packed.
 */
export const DECK_MIN_VEHICLES = 15;
export const DECK_MAX_SQM_PER_VEHICLE = 60;

/** The line stored with a count that was masked. */
export const ROOF_MASK_SOURCE = "OSM buildings";

/** A roof; `holes` are courtyards, which are open ground. */
export interface RoofFootprint {
  ring: LonLat[];
  holes: LonLat[][];
}

function isCarPark(tags: OsmTags): boolean {
  return (
    tags.building === "parking" ||
    tags.parking === "multi-storey" ||
    tags.parking === "rooftop"
  );
}

const footprintsOf = (building: OsmArea): RoofFootprint[] =>
  polygonParts(building.geometry).map(([ring, ...holes]) => ({ ring, holes }));

/** The footprints that cannot carry parked vehicles. */
export function maskingRoofs(buildings: readonly OsmArea[]): RoofFootprint[] {
  return buildings.filter((b) => !isCarPark(b.tags)).flatMap(footprintsOf);
}

/**
 * The roof each point stands on (the first footprint it lies
 * `ROOF_INSET_M` inside) as an index into `areas`, the m² of each roof hit;
 * -1: open ground. Stored with the vehicles, so the mask can be applied to
 * any subset of them later without the footprints.
 */
export function roofAssignments(
  points: readonly LonLat[],
  roofs: readonly RoofFootprint[],
): { roofByPoint: number[]; areas: number[]; hit: RoofFootprint[] } {
  const boxes = roofs.map(({ ring }) => {
    const lons = ring.map(([lon]) => lon);
    const lats = ring.map(([, lat]) => lat);
    return {
      west: Math.min(...lons),
      east: Math.max(...lons),
      south: Math.min(...lats),
      north: Math.max(...lats),
    };
  });
  const hit: RoofFootprint[] = [];
  const roofByPoint = points.map((point) => {
    const [lon, lat] = point;
    const roof = roofs.find((r, i) => {
      const box = boxes[i];
      return (
        lon >= box.west &&
        lon <= box.east &&
        lat >= box.south &&
        lat <= box.north &&
        ringContains(r.ring, point) &&
        !r.holes.some((hole) => ringContains(hole, point)) &&
        distanceToRingM(point, r.ring) >= ROOF_INSET_M
      );
    });
    if (!roof) return -1;
    const known = hit.indexOf(roof);
    return known >= 0 ? known : hit.push(roof) - 1;
  });
  return { roofByPoint, areas: hit.map((r) => ringAreaSqm(r.ring)), hit };
}

/** Whether `count` detections on a roof of `areaSqm` make it a parking deck. */
export function isParkingDeck(count: number, areaSqm: number): boolean {
  return (
    count >= DECK_MIN_VEHICLES && areaSqm / count <= DECK_MAX_SQM_PER_VEHICLE
  );
}

/** Courtyards one drawn outline carries (the overlay's IPC limit). */
const MAX_HOLES = 100;

/**
 * The buildings around a store with what they are to the mask, for the map.
 * `vehicles` are the shown image's counted vehicles, so a removed roof
 * holds none and a kept deck all of its own.
 */
export function buildingOverlay(
  around: OsmSurroundings | null,
  { lat, lon, vehicles, radiusM }: BuildingOverlayRequest,
): BuildingOverlay {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  const inView = ({ ring }: RoofFootprint): boolean =>
    ring.some(
      ([x, y]) => Math.abs(x - lon) <= dLon && Math.abs(y - lat) <= dLat,
    );
  const buildings = around?.buildings ?? [];
  const roofs = maskingRoofs(buildings);
  const { roofByPoint, areas, hit } = roofAssignments(vehicles, roofs);
  const decks = new Set(
    hit.filter((_, i) =>
      isParkingDeck(roofByPoint.filter((r) => r === i).length, areas[i]),
    ),
  );
  const draw = (
    roof: RoofFootprint,
    role: BuildingOverlayBuilding["role"],
  ): BuildingOverlayBuilding => ({
    ring: roof.ring,
    ...(roof.holes.length ? { holes: roof.holes.slice(0, MAX_HOLES) } : {}),
    role,
  });
  const drawn = [
    ...roofs
      .filter(inView)
      .map((roof) => draw(roof, decks.has(roof) ? "deck" : "roof")),
    ...buildings
      .filter((b) => isCarPark(b.tags))
      .flatMap(footprintsOf)
      .filter(inView)
      .map((roof) => draw(roof, "parking")),
  ];
  return {
    available: around != null,
    buildings: drawn.slice(0, MAX_BUILDING_OVERLAY_BUILDINGS),
    attribution: OSM_ATTRIBUTION,
    truncated: drawn.length > MAX_BUILDING_OVERLAY_BUILDINGS,
    radiusM,
  };
}
