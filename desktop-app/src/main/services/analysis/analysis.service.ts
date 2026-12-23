import { app } from "electron";
import {
  analysisSteps,
  quarterEndsOf,
  type Analysis,
  type AnalysisInput,
} from "@shared/analysis/assemble";
import { storeOccupancy } from "@shared/analysis/occupancy";
import type { SeriesScene } from "@shared/image-series";
import { isPilotOnly } from "@shared/imagery-sources";
import type { Steps } from "@shared/steps";
import {
  HELD_OUT_FROM,
  type AnalysisOverview,
  type AnalysisQuery,
  type ChainAnalysis,
  type ChainQuarter,
  type QuarterAnalysis,
  type StoreOccupancy,
  type StudyEvent,
  type StudyStatus,
} from "@shared/types";
import { appError } from "@shared/errors";
import { databaseVersion } from "../../db/database";
import {
  addStudyEvent,
  listStudyEvents,
  readAnnouncementPicks,
  tickersWith,
  writeAnnouncementPick,
} from "../../db/study.repo";
import { readWatchlistHead } from "../../db/watchlists.repo";
import { inSlices } from "../core/slices";
import { activeModelId, isCustomDetector } from "../imagery/detection.service";
import { readSeries } from "../image-series";
import { readPrices } from "../prices/prices.service";
import { referenceData } from "../reference/firms";
import { example } from "../watchlists/example";
import { requireWatchlist } from "../watchlists/watchlists.service";

/**
 * Loads what `shared/analysis` needs and records what the study must not
 * forget: which chains' fill was set against their return for the first
 * time, and whose held-out period was opened.
 */

/** research/SPECIFICATION.md as this version of the app implements it. */
export const SPECIFICATION = {
  version: "draft 0.4 of 23 December 2026",
  frozen: false,
} as const;

function record(kind: StudyEvent["kind"], tickers: Iterable<string>): void {
  const known = tickersWith(kind);
  const added = [...new Set(tickers)].filter((t) => !known.has(t)).sort();
  if (added.length === 0) return;
  addStudyEvent({
    kind,
    at: new Date().toISOString(),
    tickers: added,
    appVersion: app.getVersion(),
  });
}

interface InputOptions {
  /** Without the images that may only be used for a pilot. */
  clearedOnly?: boolean;
}

/** Everything an analysis of the watchlist reads. */
function* inputSteps(
  watchlistId: string,
  { clearedOnly }: InputOptions,
): Steps<AnalysisInput> {
  const watchlist = requireWatchlist(watchlistId);
  if (watchlist.synthetic) return example();
  const modelId = activeModelId();
  const scenes = new Map<string, SeriesScene[]>();
  for (const store of watchlist.stores) {
    yield;
    const all = readSeries(watchlistId, store, modelId);
    scenes.set(
      store.id,
      clearedOnly ? all.filter((s) => !isPilotOnly(s.image)) : all,
    );
  }
  const { chains, market } = readPrices();
  return {
    synthetic: false,
    stores: watchlist.stores,
    scenes,
    reference: referenceData(),
    picks: readAnnouncementPicks(),
    prices: chains,
    market,
    instrument: { detector: modelId, threshold: null },
    customDetector: isCustomDetector(),
    opened: tickersWith("held-out-opened"),
    specification: SPECIFICATION,
    now: new Date().toISOString(),
  };
}

export function analysisInput(
  watchlistId: string,
  options: InputOptions = {},
): Promise<AnalysisInput> {
  return inSlices(inputSteps(watchlistId, options));
}

export interface AnalysedInput {
  input: AnalysisInput;
  analysis: Analysis;
}

/** A page and its export ask for the same analysis several times. */
const HELD_MAX = 2;
const held = new Map<string, Promise<AnalysedInput>>();

/** Changes with everything an analysis reads. */
function versionOf(query: AnalysisQuery, options: InputOptions): string {
  const { opening, changes } = databaseVersion();
  return JSON.stringify([
    opening,
    changes,
    activeModelId(),
    isCustomDetector(),
    new Date().toISOString().slice(0, 10),
    query,
    options,
  ]);
}

/** The analysis with what it was computed from; records nothing. */
export function analysed(
  query: AnalysisQuery,
  options: InputOptions = {},
): Promise<AnalysedInput> {
  const version = versionOf(query, options);
  const known = held.get(version);
  if (known) return known;
  const result = (async () => {
    const input = await analysisInput(query.watchlistId, options);
    return { input, analysis: await inSlices(analysisSteps(input, query)) };
  })();
  result.catch(() => held.delete(version));
  held.set(version, result);
  if (held.size > HELD_MAX) held.delete(held.keys().next().value!);
  return result;
}

/** A fill is on view next to a return of the same quarter. */
const isPaired = (q: ChainQuarter): boolean =>
  q.counted > 0 && (q.return.value != null || q.quarterReturn.value != null);

/** Records the first pairings of real chains among quarters on view. */
export function notePairings(
  { synthetic }: AnalysisInput,
  quarters: readonly ChainQuarter[],
): void {
  if (!synthetic)
    record(
      "first-pairing",
      quarters.filter(isPaired).map((q) => q.ticker),
    );
}

export async function analysisOverview(
  query: AnalysisQuery,
): Promise<AnalysisOverview> {
  const { input, analysis } = await analysed(query);
  const overview = analysis.overview();
  notePairings(input, overview.quarters);
  return overview;
}

/** Null: the watchlist has no store of the chain. */
export async function analysisChain(
  query: AnalysisQuery,
  ticker: string,
): Promise<ChainAnalysis | null> {
  const { input, analysis } = await analysed(query);
  const chain = analysis.chain(ticker);
  if (chain) notePairings(input, chain.quarters);
  return chain;
}

/** Null: the chain has no such quarter. */
export async function analysisQuarter(
  query: AnalysisQuery,
  ticker: string,
  periodEnd: string,
): Promise<QuarterAnalysis | null> {
  const { input, analysis } = await analysed(query);
  const quarter = analysis.quarter(ticker, periodEnd);
  if (quarter) notePairings(input, [quarter.quarter]);
  return quarter;
}

function* occupancySteps(input: AnalysisInput): Steps<StoreOccupancy[]> {
  const rows: StoreOccupancy[] = [];
  for (const store of input.stores) {
    yield;
    const scenes = input.scenes.get(store.id) ?? [];
    const ends = quarterEndsOf(input.reference, store);
    rows.push(storeOccupancy(store, scenes, input.instrument, ends));
  }
  return rows;
}

/** None for a watchlist deleted meanwhile: the page may ask once more. */
export async function occupancyOfStores(
  watchlistId: string,
): Promise<StoreOccupancy[]> {
  if (!readWatchlistHead(watchlistId)) return [];
  return inSlices(occupancySteps(await analysisInput(watchlistId)));
}

export function pickAnnouncement(
  ticker: string,
  periodEnd: string,
  accession: string | null,
): void {
  const known = referenceData().filings.get(ticker) ?? [];
  if (accession && !known.some((f) => f.accession === accession))
    throw appError("NOT_FOUND", `${ticker} has no report ${accession}.`);
  writeAnnouncementPick(ticker, periodEnd, accession);
}

export function studyStatus(): StudyStatus {
  const events = listStudyEvents();
  return {
    heldOutFrom: HELD_OUT_FROM,
    opened: [...tickersWith("held-out-opened", events)].sort(),
    events,
    specification: SPECIFICATION,
  };
}

/** Opens the held-out period of the tickers, for good. */
export function openHeldOut(tickers: readonly string[]): StudyStatus {
  record("held-out-opened", tickers);
  return studyStatus();
}
