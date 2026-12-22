import type { FirmFacts, ReferenceData } from "@shared/analysis/assemble";
import type { Filing } from "@shared/analysis/announcements";
import { headerKey } from "../io/table-text";
import { SegmentSchema } from "@shared/types";
import { readDataFile } from "./data-files";

/** The study's firms with their fiscal quarters and reports (SEC EDGAR). */

export interface Firm extends FirmFacts {
  ticker: string;
  /** Sells groceries in every store. */
  grocery: boolean;
}

let firmList: Firm[] | null = null;
let reference: ReferenceData | null = null;

export function firms(): readonly Firm[] {
  firmList ??= readDataFile("firms").map((row) => ({
    ticker: row.ticker,
    name: row.firm,
    segment: SegmentSchema.parse(row.segment),
    grocery: row.grocery === "yes",
    delistedIn: Number(/^until (\d{4})$/.exec(row.listed)?.[1]) || null,
  }));
  return firmList;
}

export function firmByTicker(ticker: string): Firm | null {
  return firms().find((f) => f.ticker === ticker) ?? null;
}

/** The firm of that name, ignoring case and punctuation. */
export function firmByName(name: string): Firm | null {
  const key = headerKey(name);
  return (key && firms().find((f) => headerKey(f.name) === key)) || null;
}

function grouped<T>(
  rows: ReadonlyArray<Record<string, string>>,
  value: (row: Record<string, string>) => T,
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.ticker);
    if (list) list.push(value(row));
    else map.set(row.ticker, [value(row)]);
  }
  return map;
}

export function referenceData(): ReferenceData {
  if (reference) return reference;
  const periods = grouped(readDataFile("fiscalPeriods"), (r) => r.period_end);
  for (const [ticker, ends] of periods)
    periods.set(ticker, [...new Set(ends)].sort());
  reference = {
    firms: new Map(firms().map((f) => [f.ticker, f])),
    periods,
    filings: grouped(readDataFile("announcements"), (r): Filing => ({
      accession: r.accession,
      acceptedAt: r.accepted_utc,
    })),
  };
  return reference;
}
