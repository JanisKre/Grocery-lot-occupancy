import { createHash } from "node:crypto";
import { app } from "electron";
import { exampleOutcomes } from "@shared/analysis/outcome-example";
import {
  outcomeKey,
  outcomeLinks,
  pairedTickers,
  type OutcomeLinksInput,
  type OutcomeSeries,
} from "@shared/analysis/outcome-links";
import { appError } from "@shared/errors";
import {
  HELD_OUT_FROM,
  OUTCOME_MEASURES,
  type OutcomeLinks,
  type OutcomeLinksRequest,
  type OutcomeMeasure,
  type OutcomePreview,
  type OutcomeSeriesInfo,
  type StudyEvent,
} from "@shared/types";
import * as repo from "../../db/outcomes.repo";
import { addStudyEvent, tickersWith } from "../../db/study.repo";
import { analysed, notePairings } from "../analysis/analysis.service";
import { referenceData } from "../reference/firms";
import { readOutcomeFile, type OutcomeRow } from "./outcome-file";

/**
 * The figures the chains reported, brought by the user as one CSV file, and
 * how the change in fill goes together with each of them.
 */

const today = (): string => new Date().toISOString().slice(0, 10);

export function outcomeStatus(): OutcomeSeriesInfo[] {
  return repo.listOutcomes();
}

export function previewOutcomes(content: string): OutcomePreview {
  return readOutcomeFile(content, referenceData().periods, today()).preview;
}

/** Replaces the series the file has values for; other series stay. */
export function importOutcomes({
  content,
  fileName,
}: {
  content: string;
  fileName: string;
}): OutcomeSeriesInfo[] {
  const { preview, rows } = readOutcomeFile(
    content,
    referenceData().periods,
    today(),
  );
  if (preview.problems.length > 0)
    throw appError(
      "OUTCOME_FILE_INVALID",
      preview.problems.map((p) => p.code).join(", "),
    );
  const groups = new Map<string, OutcomeRow[]>();
  for (const row of rows) {
    const key = outcomeKey(row.ticker, row.measure);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const hash = createHash("sha256").update(content).digest("hex");
  const importedAt = new Date().toISOString();
  const series = [...groups.values()].map((group) => {
    const points = group
      .map(({ periodEnd, value, accession, downloadedOn }) => ({
        periodEnd,
        value,
        accession,
        downloadedOn,
      }))
      .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
    const info: OutcomeSeriesInfo = {
      ticker: group[0].ticker,
      measure: group[0].measure,
      source: "file",
      sourceName: fileName.slice(0, 300),
      importedAt,
      hash,
      values: points.length,
      heldOut: points.filter((p) => p.periodEnd >= HELD_OUT_FROM).length,
      from: points[0].periodEnd,
      to: points[points.length - 1].periodEnd,
    };
    return { info, points };
  });
  repo.saveOutcomes(series);
  return series.map((s) => s.info);
}

export function removeOutcomes(ticker: string | null): void {
  repo.deleteOutcomes(ticker);
}

const PAIRING_EVENTS: Record<OutcomeMeasure, StudyEvent["kind"]> = {
  transactions: "first-pairing-transactions",
  comparable_sales: "first-pairing-sales",
  revenue_surprise: "first-pairing-surprise",
};

/** Records which real chains' fill was set against an outcome for the first time. */
function noteOutcomePairings(
  input: OutcomeLinksInput,
  ticker: string | null,
): void {
  for (const measure of OUTCOME_MEASURES) {
    const kind = PAIRING_EVENTS[measure];
    const known = tickersWith(kind);
    const added = pairedTickers(input, ticker, measure)
      .filter((t) => !known.has(t))
      .sort();
    if (added.length > 0)
      addStudyEvent({
        kind,
        at: new Date().toISOString(),
        tickers: added,
        appVersion: app.getVersion(),
      });
  }
}

let exampleSeries: Map<string, OutcomeSeries> | null = null;

/** The example's invented figures, the same whatever is asked. */
async function exampleSeriesOf(
  watchlistId: string,
): Promise<Map<string, OutcomeSeries>> {
  if (exampleSeries) return exampleSeries;
  const { input, analysis } = await analysed({
    watchlistId,
    window: "announcement",
    knowledge: "hindsight",
    includeHeldOut: false,
  });
  exampleSeries = exampleOutcomes(analysis.overview().quarters, input.now);
  return exampleSeries;
}

/** Null: the watchlist has no quarter of the ticker. */
export async function outcomeLinksOf({
  ticker,
  ...query
}: OutcomeLinksRequest): Promise<OutcomeLinks | null> {
  const { input, analysis } = await analysed({
    ...query,
    window: "announcement",
  });
  const { quarters } = analysis.overview();
  const linksInput: OutcomeLinksInput = {
    synthetic: input.synthetic,
    quarters,
    outcomes: input.synthetic
      ? await exampleSeriesOf(query.watchlistId)
      : repo.readOutcomes(),
    opened: input.opened,
    includeHeldOut: query.includeHeldOut,
    marketAdjusted: input.market != null,
    measure: query.measure ?? "fill",
  };
  const links = outcomeLinks(linksInput, ticker);
  if (links && !input.synthetic) {
    noteOutcomePairings(linksInput, ticker);
    notePairings(
      input,
      quarters.filter((q) => ticker == null || q.ticker === ticker),
    );
  }
  return links;
}
