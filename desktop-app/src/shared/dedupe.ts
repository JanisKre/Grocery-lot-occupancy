import { haversineM } from "./geo";
import { addressKey, businessNameKey } from "./name-normalize";
import type { StoreInput } from "./types";
import { addressRegion } from "./us-address";

/**
 * Duplicate detection for stores added to a watchlist. Two entries are the
 * same store if they are the same OpenStreetMap object. Otherwise the brand
 * must match (`sameBrand`), and the entries must lie at the same place: closer than 150 m, or at the same address in the same
 * town. When in doubt they are two stores: a store listed twice can be seen
 * and removed, one that was merged away cannot.
 */

export const NEAR_METERS = 150;
/** A geocoder that knows only the street or the ZIP code is this far off. */
export const SAME_ADDRESS_METERS = 5_000;

export type StoreIdentity = Pick<
  StoreInput,
  | "name"
  | "chain"
  | "banner"
  | "address"
  | "state"
  | "postcode"
  | "lat"
  | "lon"
  | "osm"
>;

const nameKey = (name: string): string =>
  businessNameKey(name).replaceAll(" ", "");

/** "Store 12" says nothing about the brand on the building. */
const STORE_NUMBER = /^(store|location|unit|no)?\d+$/;

/**
 * Whether both can be the same brand. The chain alone does not say so: a
 * Marshalls next to a HomeGoods, or a Sam's Club next to a Walmart, are two
 * stores of one chain.
 */
function sameBrand(a: StoreIdentity, b: StoreIdentity): boolean {
  const [x, y] = [a, b].map((s) => {
    const brand = nameKey(s.banner || s.name);
    const chain = nameKey(s.chain);
    const isChain = brand.startsWith(chain) || STORE_NUMBER.test(brand);
    return { brand, chain: isChain ? chain : null };
  });
  return (
    // "Kroger" may be the "Kroger Marketplace", "TJ Maxx" is "T.J. Maxx".
    x.brand.startsWith(y.brand) ||
    y.brand.startsWith(x.brand) ||
    (x.chain != null && x.chain === y.chain)
  );
}

interface Place {
  /** "100 main st" of "100 Main Street, Mason, OH 45040" */
  street: string;
  houseNumber: string | null;
  whole: string;
  namesTown: boolean;
  state: string | null;
  postcode: string | null;
}

function placeOf(store: StoreIdentity): Place | null {
  if (!store.address) return null;
  const [street, ...rest] = store.address.split(",");
  const region = addressRegion(store.address);
  const key = addressKey(street);
  return {
    street: key,
    houseNumber: /^\d+/.exec(key)?.[0] ?? null,
    whole: addressKey(store.address),
    // "Mason" is left of ", Mason, OH 45040"; nothing is of ", OH 45040".
    namesTown: rest.some(
      (part) =>
        /[a-z]/i.test(part) && !/^\s*[A-Z]{2}(\s+\d{5}\S*)?\s*$/.test(part),
    ),
    state: store.state ?? region.state,
    postcode: (store.postcode ?? region.postcode)?.slice(0, 5) ?? null,
  };
}

/** Same street and ZIP code, or same street, town and state. */
function sameAddress(a: Place, b: Place): boolean {
  if (a.postcode && b.postcode)
    return a.postcode === b.postcode && a.street === b.street;
  return (
    a.state != null &&
    a.state === b.state &&
    a.whole === b.whole &&
    (a.namesTown || b.namesTown)
  );
}

export function isSameStore(a: StoreIdentity, b: StoreIdentity): boolean {
  if (a.osm && b.osm) return a.osm === b.osm;
  const away = haversineM(a.lat, a.lon, b.lat, b.lon);
  if (away >= (a.address && b.address ? SAME_ADDRESS_METERS : NEAR_METERS))
    return false;
  if (!sameBrand(a, b)) return false;
  const [placeA, placeB] = [placeOf(a), placeOf(b)];
  if (!placeA || !placeB) return away < NEAR_METERS;
  if (sameAddress(placeA, placeB)) return true;
  // A geocoder that finds no street puts both in the middle of the town.
  const numbers = [placeA.houseNumber, placeB.houseNumber];
  if (numbers[0] && numbers[1] && numbers[0] !== numbers[1]) return false;
  return away < NEAR_METERS;
}

export interface DedupeResult<T> {
  unique: T[];
  /** The row left out, its place in `rows`, and the store it repeats. */
  duplicates: { index: number; row: T; of: StoreIdentity }[];
}

/**
 * Cells of more than 5 km each way (0.2° of longitude at 72° north are
 * 6.9 km): a store is only compared with those in its cell and around it.
 */
const CELL_LAT = 0.05;
const CELL_LON = 0.2;

/**
 * Splits `rows` into new stores and ones that repeat a store already in the
 * watchlist or an earlier row. Fast for lists of thousands.
 */
export function dedupeStores<T extends StoreIdentity>(
  existing: readonly StoreIdentity[],
  rows: readonly T[],
): DedupeResult<T> {
  const byCell = new Map<string, StoreIdentity[]>();
  const byOsm = new Map<string, StoreIdentity>();
  const cellOf = (s: StoreIdentity): [number, number] => [
    Math.floor(s.lat / CELL_LAT),
    Math.floor(s.lon / CELL_LON),
  ];
  const remember = (s: StoreIdentity): void => {
    const cell = cellOf(s).join();
    byCell.set(cell, [...(byCell.get(cell) ?? []), s]);
    if (s.osm) byOsm.set(s.osm, s);
  };
  const known = (row: T): StoreIdentity | undefined => {
    const same = row.osm && byOsm.get(row.osm);
    if (same) return same;
    const [y, x] = cellOf(row);
    for (const dy of [0, -1, 1])
      for (const dx of [0, -1, 1]) {
        const found = byCell
          .get(`${y + dy},${x + dx}`)
          ?.find((s) => isSameStore(s, row));
        if (found) return found;
      }
    return undefined;
  };
  existing.forEach(remember);
  const result: DedupeResult<T> = { unique: [], duplicates: [] };
  for (const [index, row] of rows.entries()) {
    const of = known(row);
    if (of) result.duplicates.push({ index, row, of });
    else {
      result.unique.push(row);
      remember(row);
    }
  }
  return result;
}
