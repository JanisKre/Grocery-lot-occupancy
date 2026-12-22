import { z } from "zod";
import type { StoredPrices } from "@shared/analysis/assemble";
import {
  IsoDaySchema,
  PriceSeriesInfoSchema,
  type PriceRole,
  type PriceSeriesInfo,
} from "@shared/types";
import { getDb, safeJson } from "./database";

/** Price series, one per symbol and role; a series is replaced as a whole. */

const PointsSchema = z.array(z.tuple([IsoDaySchema, z.number().positive()]));

export function listPriceSeries(): PriceSeriesInfo[] {
  const rows = getDb()
    .prepare("SELECT info FROM prices ORDER BY role DESC, symbol")
    .all() as Array<{ info: string }>;
  return rows.flatMap((row) => {
    const parsed = PriceSeriesInfoSchema.safeParse(safeJson(row.info));
    return parsed.success ? [parsed.data] : [];
  });
}

export function savePriceSeries(
  info: PriceSeriesInfo,
  points: ReadonlyArray<readonly [string, number]>,
): void {
  const db = getDb();
  db.transaction(() => {
    // There is one market series; another one replaces it.
    if (info.role === "market")
      db.prepare("DELETE FROM prices WHERE role = 'market'").run();
    db.prepare(
      `INSERT OR REPLACE INTO prices (symbol, role, info, points)
       VALUES (?, ?, ?, ?)`,
    ).run(info.symbol, info.role, JSON.stringify(info), JSON.stringify(points));
  })();
}

export function updatePriceInfo(info: PriceSeriesInfo): void {
  getDb()
    .prepare("UPDATE prices SET info = ? WHERE symbol = ? AND role = ?")
    .run(JSON.stringify(info), info.symbol, info.role);
}

export function deletePriceSeries(symbol: string, role: PriceRole): void {
  getDb()
    .prepare("DELETE FROM prices WHERE symbol = ? AND role = ?")
    .run(symbol, role);
}

/** The stored series with their closes, by symbol, and the market series. */
export function readPrices(): {
  chains: Map<string, StoredPrices>;
  market: StoredPrices | null;
} {
  const rows = getDb()
    .prepare("SELECT info, points FROM prices")
    .all() as Array<{
    info: string;
    points: string;
  }>;
  const chains = new Map<string, StoredPrices>();
  let market: StoredPrices | null = null;
  for (const row of rows) {
    const info = PriceSeriesInfoSchema.safeParse(safeJson(row.info));
    const points = PointsSchema.safeParse(safeJson(row.points));
    if (!info.success || !points.success) continue;
    const series: StoredPrices = {
      info: info.data,
      symbol: info.data.symbol,
      adjusted: info.data.adjusted,
      dates: points.data.map(([day]) => day),
      closes: points.data.map(([, close]) => close),
      confirmedJumps: new Set(
        info.data.jumps.filter((j) => j.confirmed).map((j) => j.day),
      ),
    };
    if (info.data.role === "market") market = series;
    else chains.set(series.symbol, series);
  }
  return { chains, market };
}
