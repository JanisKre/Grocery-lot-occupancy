import {
  outlineId,
  sceneCountAt,
  sourceClassOf,
  type SeriesScene,
} from "../image-series";
import { isPilotOnly } from "../imagery-sources";
import { atOnce, type Steps } from "../steps";
import {
  HELD_OUT_FROM,
  type EstimateGap,
  type EstimateLimit,
  type AnalysisOverview,
  type AnalysisQuery,
  type Announcement,
  type AnnouncementStatus,
  type ChainAnalysis,
  type ChainImage,
  type ChainQuarter,
  type ChainRow,
  type ExclusionReason,
  type FillBasis,
  type Limitation,
  type PriceLine,
  type PriceSeriesInfo,
  type Provenance,
  type QuarterAnalysis,
  type QuarterImage,
  type ReturnMeasure,
  type ReturnWindow,
  type Segment,
  type Store,
} from "../types";
import {
  imageExclusion,
  lotCapacity,
  lotEstimated,
  lotUnanswered,
  type Instrument,
} from "./admissibility";
import {
  REPORT_DAYS,
  announcementOf,
  filingsFor,
  tradingDayFrom,
  type Filing,
} from "./announcements";
import { daysBetween } from "./dates";
import { dayAdjusted } from "./day-effects";
import { bootstrapInterval } from "./bootstrap";
import { chainEstimate, pooledEstimate, type Options } from "./estimates";
import {
  MIN_PAIRS,
  SQM_PER_SPACE,
  capacityOf,
  fillMeasure,
  median,
  pairedImages,
  sameStoreChanges,
  storeFills,
  type FillImage,
  type StoreValue,
} from "./fill";
import {
  STUDY_WINDOW,
  calendarQuarterOf,
  inStudyWindow,
  isQuarter,
  quarterIndex,
  yearEarlierIndex,
} from "./fiscal";
import {
  DRIFT_END,
  tradingDaysOf,
  windowReturn,
  windowStart,
  type PriceSeries,
} from "./returns";
import { changeWeights, regionCoverage } from "./regions";
import {
  closedDays,
  robustnessOf,
  type DayFill,
  type RobustChain,
} from "./robustness";
import { sceneAdjusted } from "./scene-peers";
import {
  MIN_CHAINS_PER_QUARTER,
  MIN_QUARTERS,
  comparablePoints,
  type PooledPoint,
} from "./stats";

/**
 * Puts stores, counted images, fiscal quarters, reports and prices together
 * into what the views show. Pure: the main process loads the data, applies
 * nothing afterwards, and sends the result. The held-out period is masked
 * here, so a withheld return never leaves this module.
 */

export interface FirmFacts {
  name: string;
  segment: Segment;
  delistedIn: number | null;
}

/** Facts about the chains: bundled for real ones, invented for the example. */
export interface ReferenceData {
  firms: ReadonlyMap<string, FirmFacts>;
  /** Fiscal quarter ends per ticker, oldest first. */
  periods: ReadonlyMap<string, readonly string[]>;
  filings: ReadonlyMap<string, readonly Filing[]>;
}

/** The fiscal quarter ends of a store's chain; empty where none are known. */
export function quarterEndsOf(
  { periods }: ReferenceData,
  { ticker }: Pick<Store, "ticker">,
): readonly string[] {
  return (ticker && periods.get(ticker)) || [];
}

export interface StoredPrices extends PriceSeries {
  /** Sent on as it is, so without what is withheld. */
  info: PriceSeriesInfo;
}

export interface AnalysisInput {
  synthetic: boolean;
  stores: readonly Store[];
  /** Store id → its image series. */
  scenes: ReadonlyMap<string, readonly SeriesScene[]>;
  reference: ReferenceData;
  /** `pickKey(ticker, periodEnd)` → the accession number the user chose. */
  picks: ReadonlyMap<string, string>;
  prices: ReadonlyMap<string, StoredPrices>;
  market: StoredPrices | null;
  instrument: Instrument;
  /** The detector is not the app's release model. */
  customDetector: boolean;
  /** Tickers whose held-out period was opened. */
  opened: ReadonlySet<string>;
  specification: { version: string; frozen: boolean };
  /** ISO timestamp of the computation. */
  now: string;
}

export function pickKey(ticker: string, periodEnd: string): string {
  return `${ticker}|${periodEnd}`;
}

/** Whether a quarter belongs to the held-out period. */
export function isHeldOut(synthetic: boolean, periodEnd: string): boolean {
  return !synthetic && periodEnd >= HELD_OUT_FROM;
}

/**
 * Whether a window of an in-sample quarter needs prices of the held-out
 * period that say more than the quarter's own report.
 *
 * The specification holds out fiscal quarters, not calendar days (section 3,
 * "Period"): the report on a quarter that ended in 2024 is that quarter's
 * outcome (section 5, Y4) also when it came in early 2025, and the run-up
 * ends before it. Both stay. The drift of +2 to +60 trading days runs on
 * into 2025 and mostly over the next, held-out quarter's report.
 */
function reachesHeldOut(
  window: ReturnWindow,
  announcement: Announcement | null,
  tradingDays: readonly string[],
): boolean {
  return (
    window === "drift" &&
    announcement != null &&
    tradingDayFrom(announcement, DRIFT_END, tradingDays) >= HELD_OUT_FROM
  );
}

/** A store's image with the reason it is left out, or its place. */
interface PlacedImage {
  store: Store;
  scene: SeriesScene;
  excluded: ExclusionReason | null;
  /** Index into the chain's quarter ends. */
  quarter: number | null;
  fill: FillImage | null;
  /** Publication day of what the fill rests on; null: not known. */
  published: string | null;
  /** Percent of capacity on a day the chain is known to be closed. */
  closedFill: number | null;
}

interface QuarterValues {
  now: PlacedImage[];
  earlier: PlacedImage[];
  /** First day of the window; images must have been published before it. */
  cutoff: string | null;
  /** The same for the announcement window. */
  reportCutoff: string | null;
  levels: StoreValue[];
  changes: StoreValue[];
}

interface Chain {
  ticker: string | null;
  name: string;
  firm: FirmFacts | null;
  stores: Store[];
  images: PlacedImage[];
  ends: readonly string[];
  quarters: ChainQuarter[];
  /** Period end → what the quarter is made of. */
  values: Map<string, QuarterValues>;
}

function placeImages(
  store: Store,
  scenes: readonly SeriesScene[],
  ends: readonly string[],
  instrument: Instrument,
): PlacedImage[] {
  return scenes.map((scene): PlacedImage => {
    const excluded = imageExclusion(scene, store, instrument, ends);
    const day = scene.image.capturedAt?.slice(0, 10);
    const quarter = day ? quarterIndex(ends, day) : null;
    const base = {
      store,
      scene,
      quarter,
      published: scene.image.publishedAt,
      closedFill: null,
    };
    if (excluded === "store-closed") {
      // Every other rule is met: the outline, the count and the day exist.
      const capacity = capacityOf(scene.outline!.areaSqm!);
      const closedFill = (100 * sceneCountAt(scene)!) / capacity;
      return { ...base, excluded, fill: null, closedFill };
    }
    if (excluded) return { ...base, excluded, fill: null };
    return {
      ...base,
      excluded: null,
      fill: {
        store: store.id,
        captured: day!,
        sourceClass: sourceClassOf(scene.image)!,
        outline: outlineId(scene.outline!),
        count: sceneCountAt(scene)!,
        capacity: capacityOf(scene.outline!.areaSqm!),
      },
    };
  });
}

/**
 * Replaces the images' fill by the measure asked for, over all chains at once:
 * holiday effects are shared by them, and neighbours are other chains. An
 * image that cannot be adjusted is left out with the reason.
 */
function adjust(chains: readonly Chain[], measure: FillBasis): void {
  if (measure === "fill") return;
  const used = chains.flatMap(({ ticker, images }) =>
    ticker
      ? images.flatMap((image) =>
          image.fill ? [{ ticker, image, fill: image.fill }] : [],
        )
      : [],
  );
  const rate = ({ fill }: (typeof used)[number]): number =>
    fill.count / fill.capacity;
  const leaveOut = (image: PlacedImage, reason: ExclusionReason): void => {
    image.excluded = reason;
    image.fill = null;
  };
  if (measure === "day-adjusted") {
    const values = dayAdjusted(
      used.map((u) => ({
        firm: u.ticker,
        store: u.fill.store,
        captured: u.fill.captured,
        sourceClass: u.fill.sourceClass,
        fill: rate(u),
      })),
    );
    used.forEach(({ image, fill }, i) => {
      const value = values[i];
      if (value == null) leaveOut(image, "day-effect-unknown");
      else image.fill = { ...fill, value };
    });
    return;
  }
  const values = sceneAdjusted(
    used.map((u) => ({
      firm: u.ticker,
      scene: u.image.scene.key,
      lat: u.image.store.lat,
      lon: u.image.store.lon,
      fill: rate(u),
    })),
  );
  const published = used.map((u) => u.image.published);
  used.forEach(({ image, fill }, i) => {
    const adjusted = values[i];
    if (!adjusted) return leaveOut(image, "no-scene-peer");
    image.fill = { ...fill, value: adjusted.value };
    // Known only once the last image it is held against is.
    const days = [i, ...adjusted.peers].map((p) => published[p]);
    image.published = days.every((d) => d != null)
      ? days.reduce((a, b) => (a! > b! ? a : b))
      : null;
  });
}

interface Report {
  status: AnnouncementStatus;
  announcement: Announcement | null;
  choices: Announcement[];
}

function reportOf(
  input: AnalysisInput,
  ticker: string,
  periodEnd: string,
  tradingDays: readonly string[],
): Report {
  const fitting = filingsFor(
    input.reference.filings.get(ticker) ?? [],
    periodEnd,
  ).map((filing) => announcementOf(filing, tradingDays));
  if (fitting.length === 0) {
    const pending =
      daysBetween(periodEnd, input.now.slice(0, 10)) <= REPORT_DAYS[1];
    return {
      status: pending ? "pending" : "missing",
      announcement: null,
      choices: [],
    };
  }
  if (fitting.length === 1)
    return { status: "found", announcement: fitting[0], choices: [] };
  const picked = input.picks.get(pickKey(ticker, periodEnd));
  const announcement = fitting.find((a) => a.accession === picked) ?? null;
  return {
    status: announcement ? "found" : "pick",
    announcement,
    choices: fitting.slice(0, 10),
  };
}

/** Why the quarter is no point of its chain's estimate; null: it is one. */
function estimateGap(
  q: Pick<
    ChainQuarter,
    "heldOut" | "periodEnd" | "change" | "pairs" | "return"
  >,
  query: AnalysisQuery,
): EstimateGap | null {
  if (query.window !== "announcement") return "window-not-tested";
  if (q.heldOut) return "held-out";
  if (!inStudyWindow(q.periodEnd)) return "outside-study-window";
  if (q.change.value == null) {
    if (query.knowledge === "known" && q.pairs.all >= MIN_PAIRS)
      return "not-known-in-time";
    return q.change.n === 0 ? "no-pairs" : "too-few-pairs";
  }
  return q.return.value == null ? "no-return" : null;
}

function withheldReturn(measure: ReturnMeasure): ReturnMeasure {
  return {
    ...measure,
    value: null,
    own: null,
    reason: "held-out",
    from: null,
    to: null,
    nextReportInside: false,
  };
}

function isKnown(
  image: PlacedImage,
  cutoff: string | null,
  today: string,
): boolean {
  const { published } = image;
  if (!published) return false;
  return cutoff == null ? published <= today : published < cutoff;
}

function fillsOf(images: readonly PlacedImage[]): FillImage[] {
  return images.flatMap((i) => (i.fill ? [i.fill] : []));
}

/** One chain with its images in place, before they are adjusted. */
function* placeChain(
  input: AnalysisInput,
  ticker: string | null,
  stores: Store[],
): Steps<Chain> {
  const firm = ticker ? (input.reference.firms.get(ticker) ?? null) : null;
  const ends = quarterEndsOf(input.reference, { ticker });
  const images: PlacedImage[] = [];
  for (const store of stores) {
    yield;
    const scenes = input.scenes.get(store.id) ?? [];
    images.push(...placeImages(store, scenes, ends, input.instrument));
  }
  const chain: Chain = {
    ticker,
    name: firm?.name ?? stores[0].chain,
    firm,
    stores,
    images,
    ends,
    quarters: [],
    values: new Map(),
  };
  return chain;
}

/** The chain's quarters: everything except what needs the other chains. */
function* buildQuarters(
  input: AnalysisInput,
  query: AnalysisQuery,
  chain: Chain,
): Steps<void> {
  const { ticker, firm, ends, images } = chain;
  if (!ticker) return;

  const byQuarter = new Map<number, PlacedImage[]>();
  for (const image of images) {
    if (image.excluded || image.quarter == null) continue;
    const list = byQuarter.get(image.quarter) ?? [];
    list.push(image);
    byQuarter.set(image.quarter, list);
  }
  const today = input.now.slice(0, 10);
  const prices = input.prices.get(ticker) ?? null;
  const tradingDays = tradingDaysOf(prices, input.market);

  // A quarter without images still has a report and a return to show.
  const listed = ends.flatMap((end, i) =>
    byQuarter.has(i) ||
    (isQuarter(ends, i) && end >= STUDY_WINDOW[0] && end <= today)
      ? [i]
      : [],
  );
  for (const index of listed) {
    yield;
    const periodEnd = ends[index];
    const previousEnd = ends[index - 1];
    const earlierIndex = yearEarlierIndex(ends, index);
    const report = reportOf(input, ticker, periodEnd, tradingDays);
    const next = isQuarter(ends, index + 1)
      ? reportOf(input, ticker, ends[index + 1], tradingDays).announcement
      : null;
    const [cutoff, reportCutoff] = [query.window, "announcement" as const].map(
      (window) =>
        windowStart(
          window === "quarter" ? "announcement" : window,
          { periodEnd, announcement: report.announcement },
          tradingDays,
        ),
    );
    const now = byQuarter.get(index) ?? [];
    const earlier =
      earlierIndex == null ? [] : (byQuarter.get(earlierIndex) ?? []);
    const known = (list: PlacedImage[]): PlacedImage[] =>
      list.filter((i) => isKnown(i, cutoff, today));
    const changesOf = (a: PlacedImage[], b: PlacedImage[]): StoreValue[] =>
      sameStoreChanges(fillsOf([...a, ...b]), ends).get(index) ?? [];
    const all = changesOf(now, earlier);
    const inTime = changesOf(known(now), known(earlier));
    const useKnown = query.knowledge === "known";
    const shown = fillsOf(useKnown ? known(now) : now);
    const shownEarlier = fillsOf(useKnown ? known(earlier) : earlier);
    const levels = storeFills(shown, ends).get(index) ?? [];
    const changes = useKnown ? inTime : all;
    chain.values.set(periodEnd, {
      now,
      earlier,
      cutoff,
      reportCutoff,
      levels,
      changes,
    });
    const paired = pairedImages(shown, shownEarlier);
    const days = paired.now.map((i) => i.captured).sort();

    const heldOut = isHeldOut(input.synthetic, periodEnd);
    const open =
      input.synthetic || (query.includeHeldOut && input.opened.has(ticker));
    const mask = (
      window: ReturnWindow,
      measure: ReturnMeasure,
    ): ReturnMeasure =>
      !open &&
      // Without prices there is nothing to withhold, and opening would not help.
      measure.reason !== "no-prices" &&
      (heldOut || reachesHeldOut(window, report.announcement, tradingDays))
        ? withheldReturn(measure)
        : measure;
    const returnInput = {
      firm: prices,
      market: input.market,
      tradingDays,
      previousEnd,
      periodEnd,
      announcement: report.announcement,
      nextDayZero: next?.dayZero ?? null,
      delistedIn: firm?.delistedIn ?? null,
      today,
    };
    const measured = windowReturn(query.window, returnInput);
    const reasons = {
      pending: "not-reported",
      pick: "pick-announcement",
      missing: "no-announcement",
      found: null,
    } as const;
    const returned: ReturnMeasure =
      measured.reason === "no-announcement"
        ? { ...measured, reason: reasons[report.status] }
        : measured;
    const quarter = {
      ticker,
      periodEnd,
      previousEnd,
      yearEarlierEnd: earlierIndex == null ? null : ends[earlierIndex],
      calendarQuarter: calendarQuarterOf(previousEnd, periodEnd),
      heldOut,
      level: fillMeasure(levels),
      change: fillMeasure(changes),
      segmentGap: null,
      segmentChains: 0,
      pairs: { all: all.length, known: inTime.length },
      counted: now.length,
      pairImages: {
        now: paired.now.length,
        yearEarlier: paired.earlier.length,
        from: days[0] ?? null,
        to: days.at(-1) ?? null,
      },
      announcementStatus: report.status,
      announcement: report.announcement,
      announcementChoices: report.choices,
      return: mask(query.window, returned),
      quarterReturn: mask("quarter", windowReturn("quarter", returnInput)),
    };
    const leftOut = estimateGap(quarter, query);
    chain.quarters.push({ ...quarter, inEstimate: leftOut == null, leftOut });
  }
}

const measureOf = (query: AnalysisQuery): FillBasis => query.measure ?? "fill";

const estimateOptions = (
  input: AnalysisInput,
  query: AnalysisQuery,
): Options => ({
  tested: query.window === "announcement",
  marketAdjusted: input.market != null,
  measure: measureOf(query),
});

function mean(values: readonly number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** Sets each quarter's change against its segment's chains. */
function compareWithSegment(chains: readonly Chain[]): void {
  const groups = new Map<string, Map<string, number[]>>();
  const keyOf = (chain: Chain, q: ChainQuarter): string =>
    `${chain.firm?.segment} ${q.calendarQuarter}`;
  for (const chain of chains) {
    if (!chain.firm) continue;
    for (const q of chain.quarters) {
      if (q.change.value == null) continue;
      const group = groups.get(keyOf(chain, q)) ?? new Map<string, number[]>();
      groups.set(keyOf(chain, q), group);
      group.set(q.ticker, [...(group.get(q.ticker) ?? []), q.change.value]);
    }
  }
  for (const chain of chains) {
    if (!chain.firm) continue;
    chain.quarters = chain.quarters.map((q) => {
      const group = groups.get(keyOf(chain, q));
      const segmentChains = group?.size ?? 0;
      return {
        ...q,
        segmentChains,
        segmentGap:
          group &&
          q.change.value != null &&
          segmentChains >= MIN_CHAINS_PER_QUARTER
            ? q.change.value - mean([...group.values()].map(mean))
            : null,
      };
    });
  }
}

interface UsedPoint extends PooledPoint {
  of: ChainQuarter;
}

/** The points of the chains' own estimates. */
function usedPoints(quarters: readonly ChainQuarter[]): UsedPoint[] {
  return quarters.flatMap((q) =>
    q.inEstimate
      ? [
          {
            chain: q.ticker,
            quarter: q.calendarQuarter,
            x: q.change.value!,
            y: q.return.value!,
            of: q,
          },
        ]
      : [],
  );
}

/** Marks the points the estimate over all chains cannot compare. */
function markIncomparable(chains: readonly Chain[]): void {
  const points = usedPoints(chains.flatMap((c) => c.quarters));
  const compared = new Set(comparablePoints(points));
  const alone = new Set(
    points.filter((p) => !compared.has(p)).map((p) => p.of),
  );
  for (const chain of chains)
    chain.quarters = chain.quarters.map((q) =>
      alone.has(q) ? { ...q, leftOut: "too-few-chains" } : q,
    );
}

const hasOutline = (store: Store): boolean =>
  store.lot != null && !lotEstimated(store);

/** What keeps a chain below the quarters an estimate needs. */
function limitsOf(
  chain: Chain,
  query: AnalysisQuery,
  hasPrices: boolean,
): EstimateLimit[] {
  if (!chain.ticker) return ["no-ticker"];
  if (chain.ends.length === 0) return ["no-fiscal-calendar"];
  const quarters = chain.quarters.filter(
    (q) => !q.heldOut && inStudyWindow(q.periodEnd),
  );
  const enough = (test: (q: ChainQuarter) => boolean): boolean =>
    quarters.filter(test).length >= MIN_QUARTERS;
  const fill = ((): EstimateLimit | null => {
    if (!chain.stores.some(hasOutline)) return "no-outlines";
    if (
      chain.images.every(
        (i) => i.excluded === "not-counted" || i.excluded === "stale",
      )
    )
      return "not-counted";
    if (chain.images.every((i) => i.excluded)) return "images-left-out";
    if (enough((q) => q.change.value != null)) return null;
    return query.knowledge === "known" &&
      enough((q) => q.pairs.all >= MIN_PAIRS)
      ? "not-known-in-time"
      : "too-few-pairs";
  })();
  const returned = ((): EstimateLimit | null => {
    if (!hasPrices) return "no-prices";
    if (enough((q) => q.return.value != null)) return null;
    const missing = quarters.filter((q) => q.return.value == null);
    const reports = missing.filter((q) => q.announcement == null);
    return 2 * reports.length >= missing.length
      ? "no-report"
      : "prices-incomplete";
  })();
  const limits = [fill, returned].flatMap((l) => (l ? [l] : []));
  // Enough of both, but not in the same quarters.
  return limits.length > 0 ? limits : ["too-few-pairs"];
}

/** In the figures, though nobody said that the lot is the store's own. */
const ownLotUnconfirmed = (store: Store): boolean =>
  store.ownLot == null && !lotUnanswered(store) && !lotEstimated(store);

/** The same of the outline itself. */
const outlineUnconfirmed = (store: Store): boolean =>
  hasOutline(store) && store.lot!.needsCheck;

function rowOf(
  input: AnalysisInput,
  query: AnalysisQuery,
  chain: Chain,
): ChainRow {
  const { stores, quarters, ticker } = chain;
  const used = chain.images.filter((i) => !i.excluded);
  const prices = ticker ? (input.prices.get(ticker) ?? null) : null;
  const withPair = quarters.filter((q) => q.pairs.all > 0);
  const withOutline = stores.filter(hasOutline).length;
  const gap = ((): ChainRow["gap"] => {
    if (!ticker) return "no-ticker";
    if (chain.ends.length === 0) return "no-fiscal-calendar";
    if (withOutline === 0) return "no-outlines";
    if (used.length === 0) return "no-images";
    if (withPair.length === 0) return "no-pairs";
    return prices ? null : "no-prices";
  })();
  const points = usedPoints(quarters);
  const estimate = chainEstimate(points, estimateOptions(input, query));
  return {
    ticker,
    chain: chain.name,
    segment: chain.firm?.segment ?? null,
    delistedIn: chain.firm?.delistedIn ?? null,
    stores: {
      total: stores.length,
      withOutline,
      lotEstimated: stores.filter(lotEstimated).length,
      counted: new Set(
        chain.images
          .filter((i) => !i.excluded || i.excluded === "no-quarters")
          .map((i) => i.store.id),
      ).size,
      sharedLot: stores.filter((s) => s.ownLot === false).length,
      lotUnanswered: stores.filter(lotUnanswered).length,
      ownLotUnconfirmed: stores.filter(ownLotUnconfirmed).length,
      outlineUnconfirmed: stores.filter(outlineUnconfirmed).length,
    },
    latest:
      withPair.at(-1) ??
      quarters.filter((q) => q.counted > 0).at(-1) ??
      quarters.filter((q) => q.announcement).at(-1) ??
      quarters.at(-1) ??
      null,
    quarters: estimate.n,
    quartersKnown: points.filter((p) => p.of.pairs.known >= MIN_PAIRS).length,
    jumpQuarters: quarters.filter(
      (q) =>
        !q.heldOut &&
        inStudyWindow(q.periodEnd) &&
        q.return.reason === "possible-split",
    ).length,
    estimate,
    limits:
      estimate.reason === "few-quarters"
        ? limitsOf(chain, query, prices != null)
        : [],
    prices: prices?.info ?? null,
    gap,
  };
}

/** Latest report first; without one last, by name. */
export function byLatestReport(a: ChainRow, b: ChainRow): number {
  const at = (row: ChainRow): string =>
    row.latest?.announcement?.acceptedAt ?? "";
  return at(b).localeCompare(at(a)) || a.chain.localeCompare(b.chain);
}

/** The images behind the chain's figures, or those of one quarter. */
function usedImages(
  input: AnalysisInput,
  query: AnalysisQuery,
  chain: Chain,
  periodEnd?: string,
): PlacedImage[] {
  const today = input.now.slice(0, 10);
  const used = new Set<PlacedImage>();
  for (const [end, values] of chain.values) {
    if (periodEnd != null && end !== periodEnd) continue;
    for (const image of [...values.now, ...values.earlier])
      if (
        query.knowledge === "hindsight" ||
        isKnown(image, values.cutoff, today)
      )
        used.add(image);
  }
  return [...used];
}

/** The same images one by one, each next to what is usual for its store. */
function chainImages(images: readonly PlacedImage[]): ChainImage[] {
  const fills = new Map<string, number[]>();
  const points = images.map(({ store, scene, fill }) => {
    const { captured, count, capacity } = fill!;
    const percent = (100 * count) / capacity;
    fills.set(store.id, [...(fills.get(store.id) ?? []), percent]);
    return {
      storeId: store.id,
      key: scene.key,
      date: captured,
      fill: percent,
    };
  });
  const typical = new Map([...fills].map(([id, all]) => [id, median(all)!]));
  return points
    .map((p) => ({ ...p, typical: typical.get(p.storeId)! }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function provenanceOf(
  input: AnalysisInput,
  query: AnalysisQuery,
  chains: readonly Chain[],
  /** Only the images of these quarters; default: every quarter. */
  periodEnd?: string,
): Provenance {
  const used = new Set(
    chains.flatMap((chain) => usedImages(input, query, chain, periodEnd)),
  );
  const excluded: Partial<Record<ExclusionReason, number>> = {};
  const considered = chains.flatMap((chain) =>
    periodEnd == null
      ? chain.images
      : quarterImages(chain, periodEnd).map((i) => i.image),
  );
  for (const image of considered) {
    if (used.has(image)) continue;
    const reason = image.excluded ?? "not-known-in-time";
    excluded[reason] = (excluded[reason] ?? 0) + 1;
  }
  const images = [...used];
  const sources = new Map<string, Provenance["sources"][number]>();
  for (const { scene } of images) {
    const label = scene.image.esri?.source
      ? `${scene.image.esri.source} (${scene.image.attribution})`
      : scene.image.label;
    const entry = sources.get(label) ?? {
      label: label.slice(0, 200),
      images: 0,
      pilotOnly: isPilotOnly(scene.image),
    };
    entry.images++;
    sources.set(label, entry);
  }
  const days = images.map((i) => i.fill!.captured).sort();
  const resolutions = images.map((i) => i.scene.image.resolutionM!);
  const lags = images.flatMap(({ fill, scene }) =>
    scene.image.publishedAt
      ? [daysBetween(fill!.captured, scene.image.publishedAt.slice(0, 10))]
      : [],
  );
  const stores = chains.flatMap((c) => c.stores);
  const measure = measureOf(query);
  const unadjusted =
    input.market?.adjusted === false ||
    chains.some(
      (c) => c.ticker && input.prices.get(c.ticker)?.adjusted === false,
    );
  const limitations: Array<[Limitation, boolean]> = [
    ["synthetic-example", input.synthetic],
    [
      "detector-not-validated-us-satellite",
      !input.synthetic &&
        images.some((i) => i.fill!.sourceClass === "satellite"),
    ],
    ["custom-detector", input.customDetector && images.length > 0],
    ["esri-pilot-only", images.some((i) => isPilotOnly(i.scene.image))],
    ["own-lot-unconfirmed", stores.some(ownLotUnconfirmed)],
    ["outline-unconfirmed", stores.some(outlineUnconfirmed)],
    ["no-weekday-adjustment", measure !== "day-adjusted"],
    [
      "day-effects-in-hindsight",
      measure === "day-adjusted" &&
        query.knowledge === "known" &&
        images.length > 0,
    ],
    ["capture-hour-unknown", true],
    ["no-market-series", input.market == null],
    ["dividends-not-included", unadjusted],
    [
      "specification-not-frozen",
      !input.synthetic && !input.specification.frozen,
    ],
    [
      "held-out-opened",
      !input.synthetic &&
        chains.some((c) => c.ticker != null && input.opened.has(c.ticker)),
    ],
  ];
  const first = images[0]?.scene;
  return {
    measure,
    synthetic: input.synthetic,
    computedAt: input.now,
    detector: input.instrument.detector ?? first?.model ?? null,
    threshold: input.instrument.threshold ?? first?.standard ?? null,
    sqmPerSpace: SQM_PER_SPACE,
    sources: [...sources.values()].sort((a, b) => b.images - a.images),
    excluded,
    capturedFrom: days[0] ?? null,
    capturedTo: days.at(-1) ?? null,
    resolutionFrom: resolutions.length
      ? resolutions.reduce((a, b) => Math.min(a, b))
      : null,
    resolutionTo: resolutions.length
      ? resolutions.reduce((a, b) => Math.max(a, b))
      : null,
    knowledge: query.window === "quarter" ? null : query.knowledge,
    publicationLagDays: median(lags),
    market: input.market?.info ?? null,
    specification: input.specification,
    limitations: limitations.flatMap(([code, applies]) =>
      applies ? [code] : [],
    ),
  };
}

/** Every image of a quarter and of the one a year earlier, used or not. */
function quarterImages(
  chain: Chain,
  periodEnd: string,
): Array<{ image: PlacedImage; leg: QuarterImage["leg"] }> {
  const index = chain.ends.indexOf(periodEnd);
  const earlier = yearEarlierIndex(chain.ends, index);
  const out: Array<{ image: PlacedImage; leg: QuarterImage["leg"] }> = [];
  for (const image of chain.images) {
    if (image.quarter == null) continue;
    if (image.quarter === index) out.push({ image, leg: "now" });
    else if (image.quarter === earlier)
      out.push({ image, leg: "year-earlier" });
  }
  return out;
}

/** The checks beside the estimate of `shown`: one chain, or all. */
function checksOf(
  input: AnalysisInput,
  query: AnalysisQuery,
  shown: readonly Chain[],
  all: readonly Chain[],
  pooled: boolean,
): ReturnType<typeof robustnessOf> {
  const part = (chains: readonly Chain[]): RobustChain[] =>
    chains.flatMap(({ ticker, firm, ends, quarters }) =>
      ticker
        ? [{ ticker, segment: firm?.segment ?? null, ends, quarters }]
        : [],
    );
  const closed: DayFill[] = [];
  const open: DayFill[] = [];
  for (const { store, fill, closedFill } of shown.flatMap((c) => c.images)) {
    if (closedFill != null) closed.push({ store: store.id, fill: closedFill });
    // As counted, whatever the measure: so are the closing days.
    else if (fill)
      open.push({ store: store.id, fill: (100 * fill.count) / fill.capacity });
  }
  return robustnessOf(
    part(shown),
    part(all),
    pooled,
    closedDays(closed, open),
    estimateOptions(input, query),
  );
}

/** Stores with a pair in any of the quarters. */
const pairedStores = (values: Iterable<QuarterValues>): Set<string> =>
  new Set([...values].flatMap((v) => v.changes.map((c) => c.store)));

export interface Analysis {
  overview(): AnalysisOverview;
  /** Null: the watchlist has no store with the ticker. */
  chain(ticker: string): ChainAnalysis | null;
  /** Null: no such quarter. */
  quarter(ticker: string, periodEnd: string): QuarterAnalysis | null;
}

export function analyse(input: AnalysisInput, asked: AnalysisQuery): Analysis {
  return atOnce(analysisSteps(input, asked));
}

/** The same in small steps, for a watchlist of thousands of stores. */
export function* analysisSteps(
  input: AnalysisInput,
  asked: AnalysisQuery,
): Steps<Analysis> {
  const query: AnalysisQuery =
    asked.window === "quarter" ? { ...asked, knowledge: "hindsight" } : asked;
  const groups = new Map<string, Store[]>();
  for (const store of input.stores) {
    const key = store.ticker ?? `chain ${store.chain}`;
    const list = groups.get(key);
    if (list) list.push(store);
    else groups.set(key, [store]);
  }
  const chains: Chain[] = [];
  for (const stores of groups.values())
    chains.push(yield* placeChain(input, stores[0].ticker, stores));
  adjust(chains, measureOf(query));
  for (const chain of chains) yield* buildQuarters(input, query, chain);
  compareWithSegment(chains);
  markIncomparable(chains);
  const find = (ticker: string): Chain | undefined =>
    chains.find((c) => c.ticker === ticker);

  return {
    overview: () => {
      const quarters = chains.flatMap((c) => c.quarters);
      return {
        chains: chains
          .map((chain) => rowOf(input, query, chain))
          .sort(byLatestReport),
        quarters,
        pooled: pooledEstimate(
          usedPoints(quarters),
          estimateOptions(input, query),
        ),
        robustness: checksOf(input, query, chains, chains, true),
        provenance: provenanceOf(input, query, chains),
      };
    },
    chain: (ticker) => {
      const chain = find(ticker);
      return chain
        ? {
            row: rowOf(input, query, chain),
            quarters: chain.quarters,
            prices: priceLine(input, query, chain),
            images: chainImages(usedImages(input, query, chain)),
            robustness: checksOf(input, query, [chain], chains, false),
            regions: regionCoverage(
              chain.stores,
              pairedStores(chain.values.values()),
            ),
            provenance: provenanceOf(input, query, [chain]),
          }
        : null;
    },
    quarter: (ticker, periodEnd) => {
      const chain = find(ticker);
      const quarter = chain?.quarters.find((q) => q.periodEnd === periodEnd);
      return chain && quarter
        ? {
            quarter,
            ...quarterChecks(chain, periodEnd),
            stores: quarterStores(input, query, chain, periodEnd),
            provenance: provenanceOf(input, query, [chain], periodEnd),
          }
        : null;
    },
  };
}

/** How sure the quarter's change is, and what it rests on. */
function quarterChecks(
  chain: Chain,
  periodEnd: string,
): Pick<QuarterAnalysis, "interval" | "weights" | "regions"> {
  const values = chain.values.get(periodEnd)!;
  return {
    interval: bootstrapInterval(values.changes, MIN_PAIRS),
    weights: changeWeights(values.changes, chain.stores, MIN_PAIRS),
    regions: regionCoverage(chain.stores, pairedStores([values])),
  };
}

function quarterStores(
  input: AnalysisInput,
  query: AnalysisQuery,
  chain: Chain,
  periodEnd: string,
): QuarterAnalysis["stores"] {
  const values = chain.values.get(periodEnd)!;
  const today = input.now.slice(0, 10);
  const percent = (rows: readonly StoreValue[]): Map<string, number> =>
    new Map(rows.map((r) => [r.store, 100 * r.value]));
  const levels = percent(values.levels);
  const changes = percent(values.changes);
  const byStore = new Map<string, QuarterImage[]>();
  for (const { image, leg } of quarterImages(chain, periodEnd)) {
    const { scene, store } = image;
    const count = sceneCountAt(scene);
    const area = scene.outline?.areaSqm;
    const list = byStore.get(store.id) ?? [];
    list.push({
      key: scene.key,
      image: scene.image,
      leg,
      sourceClass: sourceClassOf(scene.image),
      count,
      fill: count != null && area ? (100 * count) / capacityOf(area) : null,
      excluded:
        image.excluded ??
        (query.knowledge === "known" && !isKnown(image, values.cutoff, today)
          ? "not-known-in-time"
          : null),
      knownBeforeReport:
        values.reportCutoff && scene.image.publishedAt
          ? isKnown(image, values.reportCutoff, today)
          : null,
    });
    byStore.set(store.id, list);
  }
  return chain.stores
    .filter((store) => byStore.has(store.id))
    .map((store) => ({
      storeId: store.id,
      name: store.name,
      capacity: lotCapacity(store),
      fill: levels.get(store.id) ?? null,
      change: changes.get(store.id) ?? null,
      images: byStore
        .get(store.id)!
        .sort((a, b) =>
          (b.image.capturedAt ?? "").localeCompare(a.image.capturedAt ?? ""),
        ),
    }));
}

/**
 * The closes for the chart, and the close on each report's day zero: both cut
 * where the held-out period starts.
 */
function priceLine(
  input: AnalysisInput,
  query: AnalysisQuery,
  chain: Chain,
): PriceLine | null {
  const prices = chain.ticker ? input.prices.get(chain.ticker) : undefined;
  if (!prices) return null;
  const open =
    input.synthetic ||
    (query.includeHeldOut && input.opened.has(chain.ticker!));
  const lastInSample =
    chain.ends.filter((end) => end < HELD_OUT_FROM).at(-1) ?? "2024-12-31";
  const cut = prices.dates[prices.dates.length - 1] > lastInSample && !open;
  const points = prices.dates.flatMap((day, i): PriceLine["points"] =>
    cut && day > lastInSample ? [] : [[day, prices.closes[i]]],
  );
  const closes = new Map(points);
  return {
    symbol: prices.symbol,
    adjusted: prices.adjusted,
    points,
    reportCloses: Object.fromEntries(
      chain.quarters.flatMap((q) =>
        q.announcement
          ? [[q.periodEnd, closes.get(q.announcement.dayZero) ?? null]]
          : [],
      ),
    ),
    withheldAfter: cut ? lastInSample : null,
  };
}
