import type { SeriesScene } from "../image-series";
import { sceneKey } from "../image-series";
import type { ImageryCandidate } from "../imagery-sources";
import { METRES_PER_DEGREE, metresPerDegreeLon } from "../geo";
import type { Segment, Store } from "../types";
import type { Filing } from "./announcements";
import type {
  AnalysisInput,
  FirmFacts,
  ReferenceData,
  StoredPrices,
} from "./assemble";
import {
  addDays,
  dayNumber,
  daysBetween,
  easter,
  isoDay,
  lastWeekday,
  nthWeekday,
  weekday,
  weekdayFrom,
} from "./dates";
import { SQM_PER_SPACE } from "./fill";

/**
 * The example watchlist: invented chains, stores, counts, reports and
 * prices, so every view can be tried without real data. Deterministic: the
 * same numbers on every computer. Nothing in it is measured, and it is
 * never mixed with real stores.
 *
 * It is built with a weak link on purpose (`EXAMPLE_RELATION`): a report's
 * abnormal return is half the chain's true change in fill plus noise. That
 * says nothing about real chains.
 */

/** Percent of return per percentage point of change in fill, and the noise. */
export const EXAMPLE_RELATION = { perPoint: 0.5, noisePercent: 3.5 } as const;

/** The example's "today"; its reports and prices end around it. */
export const EXAMPLE_NOW = "2026-12-18T12:00:00.000Z";
const EXAMPLE_TODAY = EXAMPLE_NOW.slice(0, 10);
const SEED = 20261221;
const FIRST_PRICE_DAY = "2015-06-01";
const THRESHOLDS = [0.2, 0.3, 0.4];
export const EXAMPLE_DETECTOR = "synthetic";
export const EXAMPLE_ATTRIBUTION = "Synthetic example, no real place";
export const EXAMPLE_IMAGE_LABEL = "Synthetic image";
export const EXAMPLE_PRICE_SOURCE = "Synthetic example";

interface ExampleChain {
  ticker: string;
  name: string;
  segment: Segment;
  stores: number;
  /** First month (1–3) in which a fiscal quarter ends. */
  endMonth: 1 | 2 | 3;
  /** Share of store-quarters with an image. */
  coverage: number;
  /**
   * Images are published within three weeks. The others' take a year at the
   * median, as in the archives; so little is known before their reports.
   */
  prompt?: boolean;
  delistedOn?: string;
  noPrices?: boolean;
  /** One quarter has a second filing to choose from. */
  twoFilings?: boolean;
}

/** Tickers carry a digit, unlike the shares on the US exchanges. */
export const EXAMPLE_CHAINS: readonly ExampleChain[] = [
  {
    ticker: "EX1",
    name: "Northfield Market",
    segment: "food_consumables",
    stores: 46,
    endMonth: 1,
    coverage: 0.95,
  },
  {
    ticker: "EX2",
    name: "Copper Basket",
    segment: "food_consumables",
    stores: 44,
    endMonth: 3,
    coverage: 0.93,
    twoFilings: true,
  },
  {
    ticker: "EX3",
    name: "Larkspur Foods",
    segment: "food_consumables",
    stores: 42,
    endMonth: 1,
    coverage: 0.93,
    prompt: true,
  },
  {
    ticker: "EX4",
    name: "Harbor Pantry",
    segment: "food_consumables",
    stores: 44,
    endMonth: 2,
    coverage: 0.95,
    delistedOn: "2021-08-13",
  },
  {
    ticker: "EX5",
    name: "Brightwater Outfitters",
    segment: "apparel_department",
    stores: 42,
    endMonth: 1,
    coverage: 0.94,
  },
  {
    ticker: "EX6",
    name: "Fernhill Apparel",
    segment: "apparel_department",
    stores: 42,
    endMonth: 1,
    coverage: 0.94,
  },
  {
    ticker: "EX7",
    name: "Tallgrass Stores",
    segment: "apparel_department",
    stores: 42,
    endMonth: 3,
    coverage: 0.94,
    noPrices: true,
  },
  {
    ticker: "EX8",
    name: "Quarrystone Home",
    segment: "home_hardlines",
    stores: 44,
    endMonth: 1,
    coverage: 0.94,
  },
  {
    ticker: "EX9",
    name: "Juniper & Vale",
    segment: "home_hardlines",
    stores: 42,
    endMonth: 2,
    coverage: 0.94,
  },
  {
    ticker: "EX10",
    name: "Millrace Tools",
    segment: "home_hardlines",
    stores: 42,
    endMonth: 1,
    coverage: 0.94,
  },
  // Too few stores for a value: thin points, and only a number of pairs.
  {
    ticker: "EX11",
    name: "Saltmarsh Grocers",
    segment: "food_consumables",
    stores: 16,
    endMonth: 1,
    coverage: 0.9,
  },
  {
    ticker: "EX12",
    name: "Pinecone Corner",
    segment: "food_consumables",
    stores: 5,
    endMonth: 3,
    coverage: 0.6,
  },
];

export const EXAMPLE_MARKET_SYMBOL = "MK1";

// --- Random numbers ---------------------------------------------------------------

/** mulberry32: small, fast and the same everywhere. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

class Random {
  private readonly next: () => number;
  constructor(stream: number) {
    this.next = generator(SEED + stream * 7_919);
  }
  uniform(from = 0, to = 1): number {
    return from + (to - from) * this.next();
  }
  int(from: number, to: number): number {
    return Math.floor(this.uniform(from, to + 1));
  }
  normal(sd: number): number {
    const u = 1 - this.next();
    return (
      sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next())
    );
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

// --- Calendar ------------------------------------------------------------------------

function monthEnd(year: number, month: number): string {
  return addDays(
    month === 12 ? isoDay(year + 1, 1, 1) : isoDay(year, month + 1, 1),
    -1,
  );
}

/** Quarter ends from late 2015 to the last one before the example's today. */
function quarterEnds(chain: ExampleChain): string[] {
  const last = chain.delistedOn ?? EXAMPLE_TODAY;
  const ends: string[] = [];
  for (let year = 2015; year <= 2026; year++) {
    for (let month = chain.endMonth; month <= 12; month += 3) {
      const end = monthEnd(year, month);
      if (end >= "2015-09-01" && end < last) ends.push(end);
    }
  }
  return ends;
}

/** Weekdays without the main US market holidays. */
function tradingDays(): string[] {
  const closed = new Set<string>();
  for (let y = 2015; y <= 2026; y++) {
    for (const day of [
      isoDay(y, 1, 1),
      nthWeekday(y, 1, 1, 3),
      nthWeekday(y, 2, 1, 3),
      addDays(easter(y), -2),
      lastWeekday(y, 5, 1),
      isoDay(y, 7, 4),
      nthWeekday(y, 9, 1, 1),
      nthWeekday(y, 11, 4, 4),
      isoDay(y, 12, 25),
    ])
      closed.add(day);
  }
  const days: string[] = [];
  for (let day = FIRST_PRICE_DAY; day < EXAMPLE_TODAY; day = addDays(day, 1)) {
    if (weekday(day) % 6 !== 0 && !closed.has(day)) days.push(day);
  }
  return days;
}

// --- Stores and images ------------------------------------------------------------------

/** Rows of stores in the open Atlantic, 2 km apart: no real place. */
function storeAt(
  chain: ExampleChain,
  chainIndex: number,
  n: number,
  random: Random,
): Store {
  const lat = Number(
    (30 + chainIndex * 0.1 + Math.floor(n / 10) * 0.018).toFixed(6),
  );
  const lon = Number((-50 + (n % 10) * 0.021).toFixed(6));
  const spaces = random.int(120, 320);
  const areaSqm = spaces * SQM_PER_SPACE;
  const width = 110;
  const dx = width / 2 / metresPerDegreeLon(lat);
  const dy = areaSqm / width / 2 / METRES_PER_DEGREE;
  const ring: Array<[number, number]> = [
    [lon - dx, lat - dy],
    [lon + dx, lat - dy],
    [lon + dx, lat + dy],
    [lon - dx, lat + dy],
    [lon - dx, lat - dy],
  ];
  const ownLot = n % 23 === 22 ? false : n % 7 === 3 ? undefined : true;
  return {
    id: `example-${chain.ticker.toLowerCase()}-${n + 1}`,
    name: `${chain.name} ${n + 1}`,
    chain: chain.name,
    ticker: chain.ticker,
    state: null,
    lat,
    lon,
    source: "synthetic",
    addedAt: EXAMPLE_NOW,
    lot: {
      polygon: { type: "Polygon", coordinates: [ring] },
      areaSqm,
      source: "synthetic",
      date: EXAMPLE_TODAY,
      needsCheck: n % 11 === 5,
    },
    ...(ownLot == null ? {} : { ownLot }),
  };
}

function sceneOf(
  store: Store,
  day: string,
  fill: number,
  chain: ExampleChain,
  random: Random,
): SeriesScene {
  const spaces = store.lot!.areaSqm / SQM_PER_SPACE;
  const count = Math.max(0, Math.round(spaces * fill));
  const lag = chain.prompt
    ? random.int(3, 21)
    : random.chance(0.2)
      ? random.int(5, 45)
      : random.int(150, 650);
  const published = addDays(day, lag);
  const image: ImageryCandidate = {
    id: `synthetic:${store.id}:${day}`,
    kind: "synthetic",
    label: EXAMPLE_IMAGE_LABEL,
    capturedAt: day,
    dateSource: "synthetic",
    publishedAt:
      published >= EXAMPLE_TODAY || random.chance(0.04) ? null : published,
    resolutionM: random.chance(0.01) ? 0.5 : 0.3,
    zoom: 20,
    attribution: EXAMPLE_ATTRIBUTION,
  };
  return {
    key: sceneKey(image),
    image,
    status: "done",
    scannedAt: EXAMPLE_NOW,
    model: EXAMPLE_DETECTOR,
    captureZoom: 20,
    tileCoverage: random.chance(0.01) ? 0.8 : 1,
    roofMask: "Synthetic",
    thresholds: THRESHOLDS,
    standard: 0.3,
    counts: [Math.round(count * 1.08), count, Math.round(count * 0.9)],
    outline: { kind: "current", areaSqm: store.lot!.areaSqm },
    ...(random.chance(0.01)
      ? {
          review: {
            excluded: "obstructed" as const,
            reviewedAt: EXAMPLE_NOW,
          },
        }
      : {}),
  };
}

// --- Prices ----------------------------------------------------------------------------------

function pricesOf(
  symbol: string,
  role: "chain" | "market",
  days: readonly string[],
  returns: readonly number[],
): StoredPrices {
  let close = 40;
  const closes = returns.map((r, i) => {
    if (i > 0) close *= 1 + r;
    return Number(close.toFixed(4));
  });
  return {
    symbol,
    adjusted: true,
    dates: days,
    closes,
    info: {
      symbol,
      role,
      source: "synthetic",
      sourceName: EXAMPLE_PRICE_SOURCE,
      retrievedAt: EXAMPLE_NOW,
      hash: "synthetic",
      adjusted: true,
      jumps: [],
      days: days.length,
      from: days[0],
      to: days[days.length - 1],
    },
  };
}

/** The whole example, ready for `analyse`. */
export function buildExample(): AnalysisInput {
  const days = tradingDays();
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  const marketRandom = new Random(0);
  const marketReturns = days.map(() => 0.0003 + marketRandom.normal(0.009));
  const firms = new Map<string, FirmFacts>();
  const periods = new Map<string, readonly string[]>();
  const filings = new Map<string, readonly Filing[]>();
  const prices = new Map<string, StoredPrices>();
  const scenes = new Map<string, readonly SeriesScene[]>();
  const stores: Store[] = [];

  EXAMPLE_CHAINS.forEach((chain, chainIndex) => {
    const random = new Random(chainIndex + 1);
    const ends = quarterEnds(chain);
    firms.set(chain.ticker, {
      name: chain.name,
      segment: chain.segment,
      delistedIn: chain.delistedOn
        ? Number(chain.delistedOn.slice(0, 4))
        : null,
    });
    periods.set(chain.ticker, ends);

    // The chain's true fill, as a deviation from its stores' usual level.
    const season = [0.03, -0.01, 0, -0.02];
    const deviation: number[] = [];
    ends.forEach((_, q) => {
      deviation.push(0.7 * (deviation[q - 1] ?? 0) + random.normal(0.016));
    });

    const chainStores = Array.from({ length: chain.stores }, (_, n) =>
      storeAt(chain, chainIndex, n, random),
    );
    stores.push(...chainStores);
    for (const store of chainStores) {
      const usual = random.uniform(0.35, 0.65);
      const series: SeriesScene[] = [];
      for (let q = 1; q < ends.length; q++) {
        if (!random.chance(chain.coverage)) continue;
        const length = daysBetween(ends[q - 1], ends[q]);
        const day = addDays(ends[q - 1], random.int(1, length));
        const fill =
          usual + season[q % 4] + deviation[q] + random.normal(0.055);
        series.push(sceneOf(store, day, fill, chain, random));
      }
      scenes.set(store.id, series.reverse());
    }

    // Reports, and the returns around them.
    const own = days.map(() => random.normal(0.012));
    const reports: Filing[] = [];
    ends.forEach((end, q) => {
      const day = weekdayFrom(addDays(end, random.int(24, 38)));
      const late = q % 3 === 1;
      if (day >= EXAMPLE_TODAY || (chain.delistedOn && day > chain.delistedOn))
        return;
      // Before the opening or after the close in New York all year round.
      reports.push({
        accession: `example-${chain.ticker}-${q}`,
        acceptedAt: `${day}T${late ? "21:10" : "11:30"}:00Z`,
      });
      if (chain.twoFilings && q === ends.length - 6)
        reports.push({
          accession: `example-${chain.ticker}-${q}-update`,
          acceptedAt: `${addDays(end, 8)}T11:30:00Z`,
        });
      if (q < 4) return;
      let zero = late ? addDays(day, 1) : day;
      while (!dayIndex.has(zero) && dayNumber(zero) < dayNumber(EXAMPLE_TODAY))
        zero = addDays(zero, 1);
      const at = dayIndex.get(zero);
      if (at == null) return;
      const change = 100 * (deviation[q] - deviation[q - 4]);
      const abnormal =
        EXAMPLE_RELATION.perPoint * change +
        random.normal(EXAMPLE_RELATION.noisePercent);
      const shares = [0.1, 0.75, 0.15];
      shares.forEach((share, k) => {
        if (at - 1 + k < own.length) own[at - 1 + k] = (share * abnormal) / 100;
      });
    });
    filings.set(chain.ticker, reports);
    if (!chain.noPrices) {
      const until = chain.delistedOn
        ? days.findIndex((d) => d > chain.delistedOn!)
        : days.length;
      prices.set(
        chain.ticker,
        pricesOf(
          chain.ticker,
          "chain",
          days.slice(0, until),
          own.slice(0, until).map((r, i) => marketReturns[i] + r),
        ),
      );
    }
  });

  const reference: ReferenceData = { firms, periods, filings };
  return {
    synthetic: true,
    stores,
    scenes,
    reference,
    picks: new Map(),
    prices,
    market: pricesOf(EXAMPLE_MARKET_SYMBOL, "market", days, marketReturns),
    instrument: { detector: EXAMPLE_DETECTOR, threshold: 0.3 },
    customDetector: false,
    opened: new Set(),
    specification: { version: "example", frozen: false },
    now: EXAMPLE_NOW,
  };
}
