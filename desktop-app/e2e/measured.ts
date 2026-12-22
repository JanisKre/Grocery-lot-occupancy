import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import Database from "better-sqlite3";

/**
 * A watchlist of a real chain with invented counts and invented closes.
 *
 * The app never lets anybody type a count in, and the tests have neither
 * network nor detector, so the images are written into the profile's
 * database while the app is closed: what a scan would have stored. Stores,
 * vehicles and closes are made up; only the chain's fiscal quarters and
 * report dates (SEC filings, bundled with the app) are real.
 */

export const TICKER = "KR";
export const CHAIN = "Kroger";
/** Enough for a value (30 pairs). */
export const STORES = 32;
/** Fiscal quarter ends with one image per store each. */
export const QUARTERS = [
  "2019-02-02",
  "2019-05-25",
  "2019-08-17",
  "2019-11-09",
  "2020-02-01",
  "2020-05-23",
  "2020-08-15",
  "2020-11-07",
  "2021-01-30",
  "2021-05-22",
  "2021-08-14",
  "2021-11-06",
  "2022-01-29",
  "2022-05-21",
  "2022-08-13",
  "2022-11-05",
  "2023-01-28",
  "2023-05-20",
  "2023-08-12",
  "2023-11-04",
  "2024-02-03",
  "2024-05-25",
  "2024-08-17",
  "2024-11-09",
  "2025-02-01",
  "2025-05-24",
  "2025-08-16",
] as const;
/** The held-out period starts with 2025 (research/SPECIFICATION.md). */
const isHeldOut = (end: string): boolean => end >= "2025";
export const COUNTED_HELD_OUT = QUARTERS.filter(isHeldOut).length;
/** Those with an image a year earlier (four quarters), before 2025. */
export const QUARTERS_USED = QUARTERS.length - 4 - COUNTED_HELD_OUT;

/**
 * The chain's held-out quarters that have ended by today. The page lists
 * them with or without images, so the number grows with the calendar.
 */
export function heldOutQuarters(): string[] {
  const today = new Date().toISOString().slice(0, 10);
  const calendar = join(
    __dirname,
    "../../research/outcomes/data/fiscal_periods.csv",
  );
  return readFileSync(calendar, "utf8")
    .split(/\r?\n/)
    .map((line) => line.split(","))
    .filter(([ticker]) => ticker === TICKER)
    .map(([, end]) => end)
    .filter((end) => isHeldOut(end) && end <= today);
}

const DAY_MS = 86_400_000;
const METRES_PER_DEGREE = 111_320;

const addDays = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** Always the same numbers between 0 and 1. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
}

interface Place {
  lat: number;
  lon: number;
}

const placeOf = (n: number): Place => ({
  lat: 38.5 + Math.floor(n / 8) * 0.05,
  lon: -99 + (n % 8) * 0.05,
});

/** A lot of 100 m by 60 m: 200 spaces. */
function lotAround({ lat, lon }: Place): [number, number][] {
  const dy = 30 / METRES_PER_DEGREE;
  const dx = 50 / (METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  return [
    [lon - dx, lat - dy],
    [lon + dx, lat - dy],
    [lon + dx, lat + dy],
    [lon - dx, lat + dy],
    [lon - dx, lat - dy],
  ];
}

/**
 * Writes a watchlist file the app can open; with `outlines: false` nobody
 * has looked for the parking lots of its stores yet.
 */
export function writeWatchlistFile(
  folder: string,
  { count = STORES, outlines = true } = {},
): string {
  const path = join(folder, "invented stores.glo");
  const stores = Array.from({ length: count }, (_, n) => {
    const place = placeOf(n);
    return {
      id: `store-${n + 1}`,
      name: `Invented store ${n + 1}`,
      chain: CHAIN,
      ticker: TICKER,
      state: "KS",
      ...place,
      source: "import",
      addedAt: "2026-01-05T12:00:00.000Z",
      ...(outlines && {
        ownLot: true,
        lot: {
          polygon: { type: "Polygon", coordinates: [lotAround(place)] },
          areaSqm: 6_000,
          source: "manual",
          date: "2026-01-05",
          needsCheck: false,
        },
      }),
    };
  });
  writeFileSync(
    path,
    JSON.stringify({
      format: "grocery-lot-occupancy/watchlist",
      version: 1,
      name: "Invented stores",
      stores,
    }),
  );
  return path;
}

/** Packs vehicles the way the app stores them (image-series/box-codec.ts). */
function packVehicles(count: number, { lat, lon }: Place): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt8(1, 0); // version
  head.writeUInt8(1, 1); // words per vehicle
  head.writeUInt32LE(count, 2);
  const vehicles = Array.from({ length: count }, (_, i) => {
    const row = Buffer.alloc(27);
    row.writeDoubleLE(lon + ((i % 20) - 10) * 0.00004, 0);
    row.writeDoubleLE(lat + (Math.floor(i / 20) - 4) * 0.00004, 8);
    row.writeFloatLE(0.9, 16);
    row.writeInt16LE(-1, 20); // on no roof
    row.writeUInt32LE(0b111, 23); // kept at every threshold
    return row;
  });
  return deflateRawSync(Buffer.concat([head, ...vehicles]));
}

/** Stores one counted Wayback image per store and quarter. App closed. */
export function countImages(userData: string): void {
  const db = new Database(join(userData, "lot-occupancy.db"), {
    fileMustExist: true,
  });
  try {
    const stores = db
      .prepare("SELECT watchlist_id AS list, id, data FROM stores")
      .all() as { list: string; id: string; data: string }[];
    const addSeries = db.prepare(
      "INSERT INTO image_series VALUES (?, ?, ?, ?, ?)",
    );
    const addScene = db.prepare("INSERT INTO scenes VALUES (?, ?, ?, ?, ?)");
    const random = randomFrom(7);
    // The chain's fill per quarter, the same for all its stores.
    const usual = QUARTERS.map(() => 80 + Math.round(random() * 40));
    db.transaction(() => {
      for (const { list, id, data } of stores) {
        const { lat, lon } = JSON.parse(data) as Place;
        addSeries.run(list, id, lat, lon, "2026-01-06T12:00:00.000Z");
        QUARTERS.forEach((end, q) => {
          const day = addDays(end, -5 - Math.floor(random() * 20));
          const count = usual[q] + Math.round(random() * 10);
          const key = `${day}|maxar`;
          const image = {
            id: `wayback:${1_000 + q}:z19`,
            kind: "esri-wayback",
            label: "Esri Wayback (Vivid)",
            capturedAt: day,
            dateSource: "esri-wayback-metadata",
            // The archive publishes about a year late.
            publishedAt: addDays(day, 380),
            resolutionM: 0.3,
            zoom: 19,
            attribution: "Esri, Maxar",
            esri: {
              provider: "esri",
              zoom: 19,
              available: true,
              capturedAt: day,
              source: "Maxar",
              collection: "Vivid",
              description: "WV03",
              resolutionM: 0.3,
              mosaicResolutionM: 0.3,
              accuracyM: 5,
              minZoom: null,
              maxZoom: null,
              release: null,
            },
            wayback: { release: 1_000 + q, publishedAt: addDays(day, 380) },
          };
          addScene.run(
            list,
            id,
            key,
            JSON.stringify({
              key,
              image,
              status: "done",
              scannedAt: "2026-01-06T12:00:00.000Z",
              model: "invented",
              radiusM: 500,
              captureZoom: 19,
              tileCoverage: 1,
              roofMask: "Invented",
              // Never the same in two images: a repeat would count once.
              candidates: 1_000 + q,
              thresholds: [0.2, 0.3, 0.4],
              standard: 0.3,
            }),
            packVehicles(count, { lat, lon }),
          );
        });
      }
    })();
  } finally {
    db.close();
  }
}

/** The last day with an invented close. */
export const LAST_CLOSE = "2025-12-31";

/**
 * Invented adjusted closes for every weekday, as a CSV file. From `halvedOn`
 * on they are half as high, like the closes of an unadjusted split.
 */
export function writePriceFile(
  folder: string,
  name: string,
  halvedOn = "9999",
): string {
  const path = join(folder, name);
  const random = randomFrom(name.length * 101);
  const lines = ["Date,Close,Adj Close"];
  let close = 40;
  for (let day = "2018-01-02"; day <= LAST_CLOSE; day = addDays(day, 1)) {
    if (new Date(day).getUTCDay() % 6 === 0) continue;
    close *= 1 + (random() - 0.499) * 0.03;
    const shown = day < halvedOn ? close : close / 2;
    lines.push(`${day},${(shown * 1.1).toFixed(2)},${shown.toFixed(4)}`);
  }
  writeFileSync(path, `${lines.join("\n")}\n`);
  return path;
}
