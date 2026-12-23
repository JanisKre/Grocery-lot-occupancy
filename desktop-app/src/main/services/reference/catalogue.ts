import { createHash } from "node:crypto";
import { drawSizes } from "@shared/catalogue-draw";
import type { LonLat } from "@shared/boundary-geometry-utils";
import { isSameStore, type StoreIdentity } from "@shared/dedupe";
import { metresPerDegreeLon, METRES_PER_DEGREE } from "@shared/geo";
import {
  CATALOGUE_SAMPLE_MAX,
  type Catalogue,
  type CatalogueChain,
  type CatalogueSample,
  type CatalogueSampleRequest,
  type StoreInput,
} from "@shared/types";
import { stateCode } from "@shared/us-address";
import { headerKey } from "../io/table-text";
import { readDataFile } from "./data-files";
import { firmByName, firms, type Firm } from "./firms";

/**
 * The bundled list of US stores of the study's chains: OpenStreetMap, and
 * what is missing there from the chains' own locators (All The Places).
 */

const ATTRIBUTION =
  "© OpenStreetMap contributors, ODbL 1.0; All The Places, CC0";

/** A few mappers wrote "Ohio" or "ca"; territories such as PR stay. */
const stateOf = (value: string): string | null =>
  /^[A-Z]{2}$/.test(value) ? value : stateCode(value);

/** A store and its key in the source, which fixes its place in a draw. */
interface Entry {
  key: string;
  store: StoreInput;
}

let entries: Entry[] | null = null;
let banners: Map<string, Firm> | null = null;

function allEntries(): Entry[] {
  if (entries) return entries;
  const byTicker = new Map(firms().map((f) => [f.ticker, f]));
  const read = (
    file: "stores" | "storesAtp",
    idOf: (row: Record<string, string>) => { key: string; osm?: string },
  ): Entry[] =>
    readDataFile(file).flatMap((row): Entry[] => {
      const firm = byTicker.get(row.ticker);
      if (!firm) return [];
      const { key, osm } = idOf(row);
      return [
        {
          key,
          store: {
            name: row.name || row.banner,
            chain: firm.name,
            banner: row.banner,
            ticker: firm.ticker,
            state: stateOf(row.state),
            ...(row.postcode ? { postcode: row.postcode } : {}),
            lat: Number(row.lat),
            lon: Number(row.lon),
            ...(osm ? { osm } : {}),
            source: "catalogue",
            retrievedOn: row.retrieved_on,
          },
        },
      ];
    });
  entries = [
    ...read("stores", (row) => {
      const osm = `${row.osm_type}/${row.osm_id}`;
      return { key: osm, osm };
    }),
    ...read("storesAtp", (row) => ({
      key: `atp/${row.atp_spider}/${row.atp_ref}`,
    })),
  ];
  return entries;
}

let stores: StoreInput[] | null = null;
const allStores = (): StoreInput[] =>
  (stores ??= allEntries().map((e) => e.store));

/** Where the list has other stores within `radiusM` of a store, any chain. */
export function otherStoresNear(
  store: StoreIdentity,
  radiusM: number,
): LonLat[] {
  const north = radiusM / METRES_PER_DEGREE;
  const east = radiusM / metresPerDegreeLon(store.lat);
  return allStores()
    .filter(
      (s) =>
        Math.abs(s.lat - store.lat) <= north &&
        Math.abs(s.lon - store.lon) <= east &&
        !isSameStore(s, store),
    )
    .map((s): LonLat => [s.lon, s.lat]);
}

/** The firm behind a brand name ("Ralphs" → Kroger); null: not known. */
export function firmByBanner(name: string): Firm | null {
  if (!banners) {
    const byTicker = new Map(firms().map((f) => [f.ticker, f]));
    banners = new Map(
      allStores().map((s) => [headerKey(s.banner!), byTicker.get(s.ticker!)!]),
    );
  }
  return banners.get(headerKey(name)) ?? null;
}

/** The firm the first known name or brand of `texts` stands for. */
export function firmOf(texts: ReadonlyArray<string | undefined>): Firm | null {
  for (const text of texts) {
    const firm = text && (firmByName(text) ?? firmByBanner(text));
    if (firm) return firm;
  }
  return null;
}

const count = (map: Map<string, number>, key: string): void => {
  map.set(key, (map.get(key) ?? 0) + 1);
};

let catalogue: Catalogue | null = null;

export function readCatalogue(): Catalogue {
  if (catalogue) return catalogue;
  const byTicker = Map.groupBy(allStores(), (s) => s.ticker!);
  const chains = firms().map((firm): CatalogueChain => {
    const own = byTicker.get(firm.ticker) ?? [];
    const names = new Map<string, number>();
    const states = new Map<string, number>();
    for (const store of own) {
      count(names, store.banner!);
      if (store.state) count(states, store.state);
    }
    return {
      ticker: firm.ticker,
      chain: firm.name,
      segment: firm.segment,
      grocery: firm.grocery,
      delistedIn: firm.delistedIn,
      stores: own.length,
      banners: [...names]
        .map(([banner, n]) => ({ banner, stores: n }))
        .sort((a, b) => b.stores - a.stores),
      states: Object.fromEntries([...states].sort()),
      withoutState: own.filter((s) => !s.state).length,
    };
  });
  catalogue = {
    chains,
    // The OpenStreetMap part; the locators' runs are pinned per chain.
    retrievedOn: allStores()[0].retrievedOn!,
    attribution: ATTRIBUTION,
  };
  return catalogue;
}

/**
 * Draws stores at random. Every store has a fixed place in the order the
 * seed gives, so a larger draw contains the smaller one and the result does
 * not depend on the order of the file. Where there is no room for all, every
 * chain gets the same number, up to its size (`drawSizes`).
 */
export function sampleCatalogue(
  request: CatalogueSampleRequest,
): CatalogueSample {
  const states = request.states && new Set(request.states);
  const byTicker = Map.groupBy(allEntries(), (e) => e.store.ticker!);
  const place = (key: string): string =>
    createHash("sha256").update(`${request.seed}:${key}`).digest("hex");
  const asked = [...new Set(request.tickers)].map((ticker) => {
    const matching = (byTicker.get(ticker) ?? []).filter(
      ({ store: s }) => !states || (s.state != null && states.has(s.state)),
    );
    const requested = Math.min(matching.length, request.perChain ?? Infinity);
    return { ticker, matching, requested };
  });
  const sizes = drawSizes(
    asked.map((a) => a.requested),
    request.room ?? CATALOGUE_SAMPLE_MAX,
  );
  return {
    stores: asked.flatMap(({ matching }, i) =>
      matching
        .map(({ key, store }) => ({ store, place: place(key) }))
        .sort((a, b) => (a.place < b.place ? -1 : 1))
        .slice(0, sizes[i])
        .map((s) => ({ ...s.store, source: "catalogue" as const })),
    ),
    chains: asked.map(({ ticker, matching, requested }, i) => ({
      ticker,
      matching: matching.length,
      requested,
      drawn: sizes[i],
    })),
    truncated: asked.some((a, i) => sizes[i] < a.requested),
  };
}
