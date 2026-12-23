import { z } from "zod";
import { outcomeKey, type OutcomeSeries } from "@shared/analysis/outcome-links";
import {
  IsoDaySchema,
  OutcomeSeriesInfoSchema,
  type OutcomeSeriesInfo,
} from "@shared/types";
import { getDb, safeJson } from "./database";

/**
 * Figures the chains reported: one series per ticker and measure, replaced
 * as a whole. Every value keeps the filing it was read from and the day.
 */

const OutcomePointSchema = z.object({
  periodEnd: IsoDaySchema,
  value: z.number(),
  accession: z.string().max(40),
  downloadedOn: IsoDaySchema,
});
export type OutcomePoint = z.infer<typeof OutcomePointSchema>;

/** All or nothing: a file is one import. */
export function saveOutcomes(
  series: ReadonlyArray<{
    info: OutcomeSeriesInfo;
    points: readonly OutcomePoint[];
  }>,
): void {
  const db = getDb();
  const insert = db.prepare(
    `INSERT OR REPLACE INTO outcomes (ticker, measure, info, points)
     VALUES (?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const { info, points } of series)
      insert.run(
        info.ticker,
        info.measure,
        JSON.stringify(info),
        JSON.stringify(points),
      );
  })();
}

export function listOutcomes(): OutcomeSeriesInfo[] {
  const rows = getDb()
    .prepare("SELECT info FROM outcomes ORDER BY ticker, measure")
    .all() as Array<{ info: string }>;
  return rows.flatMap((row) => {
    const parsed = OutcomeSeriesInfoSchema.safeParse(safeJson(row.info));
    return parsed.success ? [parsed.data] : [];
  });
}

/** Held-out values included: only for `outcomeLinks`, which masks them. */
export function readOutcomes(): Map<string, OutcomeSeries> {
  const rows = getDb()
    .prepare("SELECT info, points FROM outcomes")
    .all() as Array<{ info: string; points: string }>;
  const out = new Map<string, OutcomeSeries>();
  for (const row of rows) {
    const info = OutcomeSeriesInfoSchema.safeParse(safeJson(row.info));
    const points = z.array(OutcomePointSchema).safeParse(safeJson(row.points));
    if (!info.success || !points.success) continue;
    out.set(outcomeKey(info.data.ticker, info.data.measure), {
      info: info.data,
      values: new Map(points.data.map((p) => [p.periodEnd, p.value])),
    });
  }
  return out;
}

/** Null: of every chain. */
export function deleteOutcomes(ticker: string | null): void {
  if (ticker == null) getDb().prepare("DELETE FROM outcomes").run();
  else getDb().prepare("DELETE FROM outcomes WHERE ticker = ?").run(ticker);
}
