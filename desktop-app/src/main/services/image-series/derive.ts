import { geometryBbox, type LonLat } from "@shared/boundary-geometry-utils";
import { METRES_PER_DEGREE, metresPerDegreeLon } from "@shared/geo";
import { keptAtIndex } from "@shared/threshold-sweep";
import type { BoundaryGeometry } from "@shared/types";
import { isParkingDeck } from "../imagery/detection/roof-mask";
import { contains, distanceToEdgeM } from "../lots/geometry";
import type { StoredVehicles } from "./box-codec";

/**
 * Counts on the lot from an image's stored vehicles, without the detector:
 * those inside the outline, with those on roofs removed unless the roof is
 * packed like a parking deck. The deck rule looks at all vehicles of the
 * capture, so an outline that cuts a deck does not turn it into a roof.
 */

export interface DerivedLot {
  /** Vehicles on the lot at each threshold. */
  counts: number[];
  /**
   * Per stored vehicle, the thresholds it is on the lot at, as a bitset
   * like `VehicleSweepBox.kept`; null where it is at none.
   */
  kept: (number[] | null)[];
}

export interface EdgeLot extends DerivedLot {
  /** Counts with the outline shrunk and grown by the edge margin. */
  edge: { low: number[]; high: number[] };
}

const pointsOf = (stored: StoredVehicles): LonLat[] =>
  stored.vehicles.map((v) => [v.lon, v.lat]);

/** The vehicles inside `outline` (all of them without one) per threshold. */
export function deriveOnLot(
  stored: StoredVehicles,
  thresholdCount: number,
  outline: BoundaryGeometry | null,
): DerivedLot {
  const inside = pointsOf(stored).map(
    (point) => outline == null || contains(outline, point),
  );
  return countOnLot(stored, decksAt(stored, thresholdCount), inside);
}

/**
 * The same with the edge band: vehicles within `marginM` of the outline
 * counted as outside (`low`) or inside (`high`).
 */
export function deriveWithEdge(
  stored: StoredVehicles,
  thresholdCount: number,
  outline: BoundaryGeometry,
  marginM: number,
): EdgeLot {
  const points = pointsOf(stored);
  const inside = points.map((point) => contains(outline, point));
  const isAround = around(outline, marginM);
  const near = points.map(
    (point) => isAround(point) && distanceToEdgeM(point, outline) <= marginM,
  );
  const decks = decksAt(stored, thresholdCount);
  const at = (mask: boolean[]): DerivedLot => countOnLot(stored, decks, mask);
  return {
    ...at(inside),
    edge: {
      low: at(inside.map((value, i) => value && !near[i])).counts,
      high: at(inside.map((value, i) => value || near[i])).counts,
    },
  };
}

/** A quick test that keeps every point within `marginM` of the outline. */
function around(
  outline: BoundaryGeometry,
  marginM: number,
): (point: LonLat) => boolean {
  const [west, south, east, north] = geometryBbox(outline);
  const dLat = (1.01 * marginM) / METRES_PER_DEGREE;
  const dLon = (1.01 * marginM) / metresPerDegreeLon((south + north) / 2);
  return ([lon, lat]) =>
    lon >= west - dLon &&
    lon <= east + dLon &&
    lat >= south - dLat &&
    lat <= north + dLat;
}

/** Per threshold: which roofs are packed like a parking deck. */
function decksAt(
  { vehicles, roofs }: StoredVehicles,
  thresholdCount: number,
): boolean[][] {
  const onRoofs = vehicles.filter((v) => v.roof >= 0);
  return Array.from({ length: thresholdCount }, (_, t) => {
    const perRoof = new Array<number>(roofs.length).fill(0);
    for (const v of onRoofs) if (keptAtIndex(v.kept, t)) perRoof[v.roof] += 1;
    return perRoof.map((count, roof) => isParkingDeck(count, roofs[roof]));
  });
}

function countOnLot(
  { vehicles }: StoredVehicles,
  decks: readonly boolean[][],
  inside: readonly boolean[],
): DerivedLot {
  const words = Math.ceil(decks.length / 32);
  const counts = new Array<number>(decks.length).fill(0);
  const kept = vehicles.map((v, i): number[] | null => {
    if (!inside[i]) return null;
    let mask: number[] | null = null;
    for (let t = 0; t < decks.length; t++) {
      if (!keptAtIndex(v.kept, t)) continue;
      if (v.roof >= 0 && !decks[t][v.roof]) continue;
      counts[t] += 1;
      mask ??= new Array<number>(words).fill(0);
      mask[t >> 5] = (mask[t >> 5] | (1 << (t & 31))) >>> 0;
    }
    return mask;
  });
  return { counts, kept };
}
