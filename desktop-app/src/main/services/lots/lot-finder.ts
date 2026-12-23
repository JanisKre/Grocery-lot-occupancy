import { difference } from "@turf/difference";
import { feature, featureCollection } from "@turf/helpers";
import { union } from "@turf/union";
import {
  geometryAreaSqm,
  geometryBbox,
  polygonParts,
  type LonLat,
} from "@shared/boundary-geometry-utils";
import { SQM_PER_SPACE } from "@shared/analysis/fill";
import { haversineM } from "@shared/geo";
import type { LotCandidate, LotCandidates } from "@shared/ipc-schema";
import type {
  BoundaryGeometry,
  LotOutline,
  SharedLotSign,
} from "@shared/types";
import {
  contains,
  distanceToEdgeM,
  gapM,
  ringAreaSqm,
  ringCentroid,
  surroundingsOf,
} from "./geometry";
import { countedSpaces, mappedSpaces } from "./mapped-spaces";
import {
  OSM_ATTRIBUTION,
  spacesTag,
  type OsmArea,
  type OsmSurroundings,
} from "./osm-areas";

/**
 * Finds a store's parking lot among the parking areas OpenStreetMap knows.
 * The areas and buildings that count are those of the Sentinel-1 pilot
 * (research/sentinel1_pilot/lots.py). The app proposes the areas next to
 * the store's own building and leaves the rest to the user. Without such an
 * area it can only estimate one (`estimatedOutline`). Where the map shows
 * that the lot may serve other shops too, both say so (`sharedSigns`).
 */

/** A parking area belongs to the surroundings with its centre this near. */
const LOT_CENTROID_M = 300;
/** Without a building around the store's point: the nearest centre. */
const BUILDING_NEAREST_M = 80;
/** Parking that is not an open surface; its cars cannot be seen. */
const NOT_SURFACE = new Set(["multi-storey", "underground", "rooftop"]);
/**
 * Widest gap between a store's building and its lot: the lane and the
 * pavement in front of the doors. Of the pilot's 75 stores with a mapped
 * building and lot, 60 have an area within 15 m, two more within 25 m.
 */
export const ADJOIN_M = 15;
/** A canopy (fuel pumps, trolleys) is no building with visitors of its own. */
const CANOPY = new Set(["roof", "carport"]);
/**
 * Other buildings count from this share of the store's floor area on: a
 * kiosk or a tyre shop on the lot does not, a row of shops does.
 */
const OTHERS_SHARE = 0.25;
/** Shops mapped in one building: the store, a counter inside it, and more. */
const SHOPS_IN_BUILDING = 3;
/**
 * More than the largest formats have: a supermarket has up to about 1,000
 * spaces, a supercenter of 20,000 m² has 1,100 at 5 spaces per 1,000 square
 * feet, and of the pilot's 50 warehouse clubs without other large buildings
 * at their lot 49 have less than 1,250. One limit for every format: the map
 * does not say reliably which one a store is, and its building may be mapped
 * as part of a row, so the lot is not measured against it.
 */
const MAX_LOT_SQM = 1_500 * SQM_PER_SPACE;
/** Slivers left over from cutting out buildings. */
const MIN_AREA_SQM = 50;

/**
 * How far from the store's building an estimated area reaches: the first of
 * these that keeps it below `MAX_ESTIMATE_SQM`. That is more than a lot has,
 * because the area goes all around the building and a lot lies on one or two
 * sides of it: 80 m around a supercenter of 20,000 m² are about 65,000 m².
 */
const ESTIMATE_REACHES_M = [80, 60, 40, 20];
const MAX_ESTIMATE_SQM = 75_000;
/** Room for fewer than about 20 cars is no lot. */
const MIN_ESTIMATE_SQM = 600;
/** A large building where the store's own is not mapped to compare with. */
const LARGE_BUILDING_SQM = 500;

const biggestRing = (geometry: BoundaryGeometry): LonLat[] =>
  polygonParts(geometry)
    .map(([outer]) => outer)
    .reduce((a, b) => (ringAreaSqm(b) > ringAreaSqm(a) ? b : a));

function centreDistanceM(geometry: BoundaryGeometry, store: LonLat): number {
  const [lon, lat] = ringCentroid(biggestRing(geometry));
  return haversineM(lat, lon, store[1], store[0]);
}

/** The building around the store's point, else the nearest one close by. */
export function storeBuilding(
  buildings: readonly OsmArea[],
  store: LonLat,
): OsmArea | null {
  const around = buildings
    .filter((b) => contains(b.geometry, store))
    .sort((a, b) => geometryAreaSqm(b.geometry) - geometryAreaSqm(a.geometry));
  if (around.length > 0) return around[0];
  const near = buildings
    .map((b) => ({ b, away: centreDistanceM(b.geometry, store) }))
    .filter(({ away }) => away <= BUILDING_NEAREST_M)
    .sort((a, b) => a.away - b.away);
  return near[0]?.b ?? null;
}

type Bbox = ReturnType<typeof geometryBbox>;
const overlaps = (a: Bbox, b: Bbox): boolean =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

const boxedOf = (
  buildings: readonly OsmArea[],
): Array<{ geometry: BoundaryGeometry; box: Bbox }> =>
  buildings.map(({ geometry }) => ({ geometry, box: geometryBbox(geometry) }));

/** The geometry less the buildings on it; null: nothing is left. */
function withoutBuildings(
  geometry: BoundaryGeometry,
  buildings: ReadonlyArray<{ geometry: BoundaryGeometry; box: Bbox }>,
): BoundaryGeometry | null {
  const box = geometryBbox(geometry);
  const on = buildings.filter((b) => overlaps(box, b.box));
  if (on.length === 0) return geometry;
  try {
    const left = difference(
      featureCollection([
        feature(geometry),
        ...on.map((b) => feature(b.geometry)),
      ]),
    );
    return left ? (left.geometry as BoundaryGeometry) : null;
  } catch (error) {
    // A malformed footprint: keep the area as it is mapped. The roof mask
    // removes detections on buildings in any case.
    console.warn("Could not cut buildings out of a parking area:", error);
    return geometry;
  }
}

interface Measured {
  area: OsmArea;
  candidate: LotCandidate;
}

/** A lot, or a part of it, for the question whom it serves. */
interface LotPart {
  geometry: BoundaryGeometry;
  areaSqm: number;
}
const partOf = ({ area, candidate }: Measured): LotPart => ({
  geometry: area.geometry,
  areaSqm: candidate.areaSqm,
});

/** The other buildings around a store's one, and how many shops are in it. */
function neighbours(
  { buildings, shops }: OsmSurroundings,
  building: OsmArea,
): { others: OsmArea[]; large: OsmArea[]; severalShops: boolean } {
  const others = buildings.filter(
    (b) =>
      b !== building &&
      !CANOPY.has(b.tags.building) &&
      // A part of the store mapped on its own is no other building.
      !contains(building.geometry, ringCentroid(biggestRing(b.geometry))),
  );
  const large = OTHERS_SHARE * geometryAreaSqm(building.geometry);
  return {
    others,
    large: others.filter((b) => geometryAreaSqm(b.geometry) >= large),
    severalShops:
      shops.filter((at) => contains(building.geometry, at)).length >=
      SHOPS_IN_BUILDING,
  };
}

/**
 * Of the areas next to the store's building, those that are the store's. In
 * a building of several shops (a mall, a row under one roof) that is the area
 * nearest to the store's own point. Otherwise an area that lies nearer to
 * another large building belongs to that one.
 */
function ownAreas(
  adjoining: readonly Measured[],
  building: OsmArea,
  others: readonly OsmArea[],
  severalShops: boolean,
): Measured[] {
  // Sorted by distance: the nearest area is the store's in any case.
  if (severalShops) return adjoining.slice(0, 1);
  return adjoining.filter(({ area }, i) => {
    const centre = ringCentroid(biggestRing(area.geometry));
    const away = (b: OsmArea): number =>
      contains(b.geometry, centre) ? 0 : distanceToEdgeM(centre, b.geometry);
    return i === 0 || others.every((other) => away(other) >= away(building));
  });
}

/**
 * Whether another store stands on the lot or at it: its point, or the mapped
 * building around its point, which is the store's own one in a row of shops.
 */
function hasOtherStore(
  own: readonly LotPart[],
  buildings: readonly OsmArea[],
  stores: readonly LonLat[],
): boolean {
  return own.some(({ geometry }) =>
    stores.some(
      (at) =>
        contains(geometry, at) ||
        distanceToEdgeM(at, geometry) <= ADJOIN_M ||
        buildings.some(
          (b) =>
            contains(b.geometry, at) && gapM(geometry, b.geometry) <= ADJOIN_M,
        ),
    ),
  );
}

function sharedSigns(
  own: readonly LotPart[],
  building: OsmArea,
  others: readonly OsmArea[],
  severalShops: boolean,
): SharedLotSign[] {
  if (own.length === 0) return [];
  const footprint = geometryAreaSqm(building.geometry);
  const sum = (areas: readonly number[]): number =>
    areas.reduce((a, b) => a + b, 0);
  const atLot = others.filter((other) =>
    own.some(({ geometry }) => gapM(geometry, other.geometry) <= ADJOIN_M),
  );
  const lot = sum(own.map(({ areaSqm }) => areaSqm));
  const signs: SharedLotSign[] = [];
  if (
    sum(atLot.map((b) => geometryAreaSqm(b.geometry))) >=
    OTHERS_SHARE * footprint
  )
    signs.push("other-buildings");
  if (severalShops) signs.push("shops-in-building");
  if (lot > MAX_LOT_SQM) signs.push("too-large");
  return signs;
}

/** `otherStores`: where the bundled list has other stores near by. */
export function findLots(
  around: OsmSurroundings,
  lat: number,
  lon: number,
  otherStores: readonly LonLat[] = [],
): LotCandidates {
  const store: LonLat = [lon, lat];
  const building = storeBuilding(around.buildings, store);
  const boxed = boxedOf(around.buildings);
  const measured = around.parking
    .filter(
      (area) =>
        !NOT_SURFACE.has(area.tags.parking) &&
        centreDistanceM(area.geometry, store) <= LOT_CENTROID_M,
    )
    .flatMap((area): Measured[] => {
      const polygon = withoutBuildings(area.geometry, boxed);
      const areaSqm = polygon ? geometryAreaSqm(polygon) : 0;
      if (!polygon || areaSqm < MIN_AREA_SQM) return [];
      // Measured from the area as mapped: a building cut out of it is close
      // to it all the same.
      const adjoinsStore =
        building != null && gapM(area.geometry, building.geometry) <= ADJOIN_M;
      const statedSpaces = spacesTag(area.tags);
      const candidate = {
        osm: area.osm,
        polygon,
        areaSqm,
        ...(statedSpaces && { statedSpaces }),
        distanceM: contains(area.geometry, store)
          ? 0
          : distanceToEdgeM(store, area.geometry),
        adjoinsStore,
        suggested: false,
      };
      return [{ area, candidate }];
    })
    .sort((a, b) => a.candidate.distanceM - b.candidate.distanceM)
    .slice(0, 200);
  let mayBeShared: SharedLotSign[] = [];
  if (building) {
    const { others, large, severalShops } = neighbours(around, building);
    const own = ownAreas(
      measured.filter(({ candidate }) => candidate.adjoinsStore),
      building,
      large,
      severalShops,
    );
    for (const { candidate } of own) candidate.suggested = true;
    const parts = own.map(partOf);
    mayBeShared = sharedSigns(parts, building, others, severalShops);
    if (hasOtherStore(parts, around.buildings, otherStores))
      mayBeShared.push("other-store");
  }
  return {
    building: building?.geometry ?? null,
    candidates: measured.map(({ candidate }) => candidate),
    mayBeShared,
    attribution: OSM_ATTRIBUTION,
  };
}

/** The proposed outline of a store's lot; null: no area is suggested. */
export function proposedOutline(
  { candidates, mayBeShared }: LotCandidates,
  {
    retrievedOn,
    detail,
    spaces,
  }: Pick<OsmSurroundings, "retrievedOn" | "detail" | "spaces">,
): LotOutline | null {
  const parts = candidates.filter((c) => c.suggested);
  if (parts.length === 0) return null;
  const polygon =
    parts.length === 1
      ? parts[0].polygon
      : (union(featureCollection(parts.map((p) => feature(p.polygon))))
          ?.geometry as BoundaryGeometry | undefined);
  if (!polygon) return null;
  const areaSqm = geometryAreaSqm(polygon);
  const mapped = mappedSpaces(
    parts,
    countedSpaces({ polygon, areaSqm }, spaces),
    retrievedOn,
  );
  return {
    polygon,
    areaSqm,
    source: "osm",
    ...(detail && { detail }),
    date: retrievedOn,
    needsCheck: true,
    osm: parts.map((p) => p.osm),
    ...(mapped.length > 0 && { mappedSpaces: mapped }),
    ...(mayBeShared.length > 0 && { mayBeShared }),
  };
}

/**
 * A stand-in for a lot the map does not show: the ground around the store's
 * building (around its point, where that is not mapped), less all buildings
 * and less what lies nearer to another large one. Streets in it stay. It lets
 * the user see images and vehicles at once and enters no figure
 * (`lotEstimated`). Null: too little ground is left.
 */
export function estimatedOutline(
  around: OsmSurroundings,
  lat: number,
  lon: number,
  otherStores: readonly LonLat[] = [],
): LotOutline | null {
  const building = storeBuilding(around.buildings, [lon, lat]);
  const near = building && neighbours(around, building);
  const large =
    near?.large ??
    around.buildings.filter(
      (b) =>
        !CANOPY.has(b.tags.building) &&
        geometryAreaSqm(b.geometry) >= LARGE_BUILDING_SQM,
    );
  const boxed = boxedOf(around.buildings);
  let lot: LotPart | null = null;
  for (const reachM of ESTIMATE_REACHES_M) {
    const ground = surroundingsOf(
      building ? biggestRing(building.geometry) : [[lon, lat]],
      reachM,
      large.map((b) => biggestRing(b.geometry)),
    );
    const geometry = ground && withoutBuildings(ground, boxed);
    lot = geometry && { geometry, areaSqm: geometryAreaSqm(geometry) };
    if (!lot || lot.areaSqm <= MAX_ESTIMATE_SQM) break;
  }
  if (!lot || lot.areaSqm < MIN_ESTIMATE_SQM || lot.areaSqm > MAX_ESTIMATE_SQM)
    return null;
  const signs: SharedLotSign[] =
    building && near
      ? sharedSigns([lot], building, near.others, near.severalShops)
      : [];
  if (hasOtherStore([lot], around.buildings, otherStores))
    signs.push("other-store");
  return {
    polygon: lot.geometry,
    areaSqm: lot.areaSqm,
    source: "estimated",
    estimateReason: "not-mapped",
    ...(around.detail && { detail: around.detail }),
    date: around.retrievedOn,
    needsCheck: true,
    ...(signs.length > 0 && { mayBeShared: signs }),
  };
}

/**
 * The same while no map server answers: a circle around the store's point.
 * Where the buildings are is not known.
 */
export function estimatedWithoutMap(
  lat: number,
  lon: number,
  date: string,
): LotOutline | null {
  const nothing = { parking: [], buildings: [], shops: [], retrievedOn: date };
  const lot = estimatedOutline(nothing, lat, lon);
  return lot && { ...lot, estimateReason: "no-map-answer" };
}
