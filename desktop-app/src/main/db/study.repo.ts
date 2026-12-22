import { pickKey } from "@shared/analysis/assemble";
import {
  StudyEventSchema,
  type StudyEvent,
  type StudyStatus,
} from "@shared/types";
import { getDb, safeJson } from "./database";

/** The study's permanent record and the reports the user picked. */

/** Oldest first. */
export function listStudyEvents(): StudyEvent[] {
  const rows = getDb()
    .prepare(
      `SELECT kind, at, tickers, app_version AS appVersion, jump
         FROM study_events ORDER BY at, id`,
    )
    .all() as Array<Record<string, string | null>>;
  return rows.flatMap((row) => {
    const parsed = StudyEventSchema.safeParse({
      ...row,
      tickers: safeJson(row.tickers!),
      jump: row.jump == null ? undefined : safeJson(row.jump),
    });
    return parsed.success ? [parsed.data] : [];
  });
}

/** Adds an entry. Entries are never changed or removed (triggers). */
export function addStudyEvent(event: StudyEvent): void {
  getDb()
    .prepare(
      `INSERT INTO study_events (kind, at, tickers, app_version, jump)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      event.kind,
      event.at,
      JSON.stringify(event.tickers),
      event.appVersion,
      event.jump ? JSON.stringify(event.jump) : null,
    );
}

/** Tickers an event of `kind` names. */
export function tickersWith(
  kind: StudyEvent["kind"],
  events: StudyStatus["events"] = listStudyEvents(),
): Set<string> {
  return new Set(
    events.filter((e) => e.kind === kind).flatMap((e) => e.tickers),
  );
}

/** `pickKey(ticker, periodEnd)` → the accession number chosen. */
export function readAnnouncementPicks(): Map<string, string> {
  const rows = getDb()
    .prepare(
      "SELECT ticker, period_end AS periodEnd, accession FROM announcement_picks",
    )
    .all() as Array<{ ticker: string; periodEnd: string; accession: string }>;
  return new Map(
    rows.map((row) => [pickKey(row.ticker, row.periodEnd), row.accession]),
  );
}

export function writeAnnouncementPick(
  ticker: string,
  periodEnd: string,
  accession: string | null,
): void {
  if (accession == null) {
    getDb()
      .prepare(
        "DELETE FROM announcement_picks WHERE ticker = ? AND period_end = ?",
      )
      .run(ticker, periodEnd);
    return;
  }
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO announcement_picks (ticker, period_end, accession)
       VALUES (?, ?, ?)`,
    )
    .run(ticker, periodEnd, accession);
}
