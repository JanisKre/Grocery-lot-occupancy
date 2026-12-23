import {
  isSameStore,
  NEAR_METERS,
  SAME_ADDRESS_METERS,
  type StoreIdentity,
} from "@shared/dedupe";
import type { ImportRow } from "@shared/types";
import { headerKey } from "./table-text";

/**
 * Finding the earlier row an imported row repeats, among the rows of the
 * same chain and name.
 *
 * Comparing each row with all earlier ones takes time quadratic in their
 * number: a file with 100,000 rows of one name would stall the app. Two
 * rows can only be the same store when they lie within a few kilometres of
 * each other, carry the same OpenStreetMap id or the same address, so the
 * earlier rows are kept by map square, by id and by address, and a row is
 * compared with the few it finds there. The answer is the one the plain
 * comparison gives: the earliest row that `isRepeat` accepts.
 */

const isPlaced = (row: ImportRow): row is ImportRow & StoreIdentity =>
  row.lat != null && row.lon != null;

/** Of two rows with the same chain and name. */
export function isRepeat(a: ImportRow, b: ImportRow): boolean {
  if (isPlaced(a) && isPlaced(b)) return isSameStore(a, b);
  return !!a.address && headerKey(a.address) === headerKey(b.address ?? "");
}

/** Two placed rows farther apart than this are never the same store. */
const REACH_METERS = Math.max(NEAR_METERS, SAME_ADDRESS_METERS);
/** One degree of latitude is at least this long. */
const METERS_PER_DEGREE = 110_500;
/** Squares hold for latitudes up to here; rows beyond it are few. */
const MAX_GRID_LATITUDE = 75;
const LAT_CELL = REACH_METERS / METERS_PER_DEGREE;
/** As wide as the reach at the highest latitude of the grid, wider below. */
const LON_CELL =
  REACH_METERS /
  (METERS_PER_DEGREE * Math.cos((MAX_GRID_LATITUDE * Math.PI) / 180));
/** Squares around the globe: the last one borders the first. */
const LON_CELLS = Math.ceil(360 / LON_CELL);

interface Kept {
  /** Position among the rows of this name, in file order. */
  order: number;
  row: ImportRow;
}

export class RepeatIndex {
  private count = 0;
  private readonly squares = new Map<string, Kept[]>();
  /** Placed rows near a pole, where squares would be too narrow. */
  private readonly polar: Kept[] = [];
  private readonly byOsm = new Map<string, Kept>();
  /** The earliest row with an address, placed or not. */
  private readonly byAddress = new Map<string, Kept>();
  /** The earliest row without a position, by address. */
  private readonly unplacedByAddress = new Map<string, Kept>();

  /** The earliest kept row that `row` repeats. */
  find(row: ImportRow): ImportRow | undefined {
    let best: Kept | undefined;
    const consider = (kept: Kept | undefined): void => {
      if (kept && (!best || kept.order < best.order) && isRepeat(row, kept.row))
        best = kept;
    };
    const address = headerKey(row.address ?? "");
    if (isPlaced(row)) {
      if (row.osm) consider(this.byOsm.get(row.osm));
      for (const kept of this.near(row.lat, row.lon)) consider(kept);
      // Against a row without a position only the address counts.
      if (row.address) consider(this.unplacedByAddress.get(address));
    } else if (row.address) {
      consider(this.byAddress.get(address));
    }
    return best?.row;
  }

  add(row: ImportRow): void {
    const kept: Kept = { order: this.count++, row };
    const first = (map: Map<string, Kept>, key: string): void => {
      if (!map.has(key)) map.set(key, kept);
    };
    const address = headerKey(row.address ?? "");
    first(this.byAddress, address);
    if (isPlaced(row)) {
      if (row.osm) first(this.byOsm, row.osm);
      if (Math.abs(row.lat) > MAX_GRID_LATITUDE) this.polar.push(kept);
      else {
        const key = squareKey(...squareOf(row.lat, row.lon));
        const square = this.squares.get(key);
        if (square) square.push(kept);
        else this.squares.set(key, [kept]);
      }
    } else {
      first(this.unplacedByAddress, address);
    }
  }

  private *near(lat: number, lon: number): Generator<Kept> {
    yield* this.polar;
    // A row near a pole can be close to rows of the top squares.
    if (Math.abs(lat) > MAX_GRID_LATITUDE) {
      for (const square of this.squares.values()) yield* square;
      return;
    }
    const [y, x] = squareOf(lat, lon);
    // The last square before the date line may be narrower than the reach.
    const span = x <= 1 || x >= LON_CELLS - 2 ? 2 : 1;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -span; dx <= span; dx++) {
        const column = (((x + dx) % LON_CELLS) + LON_CELLS) % LON_CELLS;
        yield* this.squares.get(squareKey(y + dy, column)) ?? [];
      }
  }
}

function squareOf(lat: number, lon: number): [number, number] {
  return [
    Math.floor(lat / LAT_CELL),
    Math.min(LON_CELLS - 1, Math.floor((lon + 180) / LON_CELL)),
  ];
}

const squareKey = (y: number, x: number): string => `${y}:${x}`;
