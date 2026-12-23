import {
  quarterEndsOf,
  type Analysis,
  type AnalysisInput,
} from "@shared/analysis/assemble";
import { imageExclusion } from "@shared/analysis/admissibility";
import { capacityOf } from "@shared/analysis/fill";
import { ownFillScenes, storeOccupancy } from "@shared/analysis/occupancy";
import { sceneCountAt } from "@shared/image-series";
import { isPilotOnly } from "@shared/imagery-sources";
import type {
  ExportTableRequest,
  Language,
  Provenance,
  Store,
} from "@shared/types";
import { analysed, notePairings } from "../analysis/analysis.service";
import {
  FILE_TEXT,
  LIMITATION_TEXT,
  MEASURE_TEXT,
  limitationsText,
  limitsOfCounts,
  sourceName,
  type Column,
} from "./texts";

/** Rows of the exported tables. Every row carries where it comes from. */

export type Cell = string | number | boolean | null;
export type Row = Partial<Record<Column, Cell>>;

export interface Table {
  columns: readonly Column[];
  /** By a key that finds the same row again in another run. */
  rows: Map<string, Row>;
  provenance: Provenance;
}

const PROVENANCE_COLUMNS = [
  "imageSource",
  "capturedFrom",
  "capturedTo",
  "resolution",
  "detector",
  "threshold",
  "specification",
  "synthetic",
  "computedAt",
  "limitations",
  "notice",
] as const satisfies readonly Column[];

const round = (value: number | null | undefined, digits = 2): number | null =>
  value == null ? null : Number(value.toFixed(digits));

function specificationText(p: Provenance, locale: Language): string {
  return p.specification.frozen
    ? p.specification.version
    : `${p.specification.version} (${FILE_TEXT.notFrozen[locale]})`;
}

function resolutionText(p: Provenance): string | null {
  if (p.resolutionFrom == null || p.resolutionTo == null) return null;
  const [from, to] = [p.resolutionFrom.toFixed(2), p.resolutionTo.toFixed(2)];
  return from === to ? from : `${from}-${to}`;
}

function provenanceCells(p: Provenance, locale: Language): Row {
  return {
    imageSource: p.sources
      .map((s) => `${sourceName(s.label, locale)}: ${s.images}`)
      .join(" | "),
    capturedFrom: p.capturedFrom,
    capturedTo: p.capturedTo,
    resolution: resolutionText(p),
    detector: p.detector && sourceName(p.detector, locale),
    threshold: p.threshold,
    specification: specificationText(p, locale),
    synthetic: p.synthetic,
    computedAt: p.computedAt,
    limitations: limitationsText(p.limitations, locale),
    notice: p.sources.some((s) => s.pilotOnly)
      ? LIMITATION_TEXT["esri-pilot-only"][locale]
      : null,
  };
}

export async function tableRows(
  request: ExportTableRequest,
  options: { clearedOnly: boolean },
): Promise<Table> {
  const { watchlistId, window, knowledge, locale } = request;
  // One store or image has no quarter to be adjusted in: as counted.
  const measure = request.rows === "quarters" ? request.measure : "fill";
  const { input, analysis } = await analysed(
    // Returns of the held-out period never leave the app in a table.
    { watchlistId, window, knowledge, measure, includeHeldOut: false },
    options,
  );
  if (request.rows === "quarters") {
    notePairings(input, analysis.overview().quarters);
    return quarterRows(analysis, request, locale);
  }
  const { provenance } = analysis.overview();
  const counts = {
    ...provenance,
    limitations: limitsOfCounts(provenance.limitations),
  };
  return request.rows === "stores"
    ? storeRows(input, counts, request)
    : imageRows(input, counts, request);
}

function quarterRows(
  analysis: Analysis,
  { window, knowledge, measure }: ExportTableRequest,
  locale: Language,
): Table {
  const overview = analysis.overview();
  // Against the neighbors a level is a difference, not a percentage.
  const level = measure === "scene-adjusted" ? "levelAgainst" : "level";
  const chainOf = new Map(overview.chains.map((c) => [c.ticker, c]));
  const { market } = overview.provenance;
  const rows = new Map<string, Row>();
  for (const q of overview.quarters) {
    if (q.counted === 0) continue;
    const chain = chainOf.get(q.ticker);
    const { provenance } = analysis.quarter(q.ticker, q.periodEnd)!;
    rows.set(`${q.ticker}|${q.periodEnd}`, {
      ticker: q.ticker,
      chain: chain?.chain ?? null,
      previousEnd: q.previousEnd,
      periodEnd: q.periodEnd,
      calendarQuarter: q.calendarQuarter,
      heldOut: q.heldOut,
      measure: MEASURE_TEXT[measure][locale],
      [level]: round(q.level.value),
      levelSe: round(q.level.se),
      levelStores: q.level.n,
      change: round(q.change.value),
      changeSe: round(q.change.se),
      pairs: q.change.n,
      changeStatus: q.change.status,
      segmentGap: round(q.segmentGap),
      reported: q.announcement?.acceptedAt ?? null,
      dayZero: q.announcement?.dayZero ?? null,
      window,
      windowFrom: q.return.from,
      windowTo: q.return.to,
      returned: round(q.return.value),
      returnOwn: round(q.return.own),
      marketAdjusted: q.return.marketAdjusted,
      dividends: q.return.dividendsIncluded,
      returnMissing: q.return.reason,
      inEstimate: q.inEstimate,
      inPooled: q.leftOut == null,
      leftOut: q.leftOut,
      knowledge,
      priceSource: chain?.prices
        ? sourceName(chain.prices.sourceName, locale)
        : null,
      priceDate: chain?.prices?.retrievedAt ?? null,
      marketSource: market
        ? `${market.symbol}, ${sourceName(market.sourceName, locale)}, ${market.retrievedAt}`
        : null,
      ...provenanceCells(provenance, locale),
    });
  }
  return {
    columns: [
      "ticker",
      "chain",
      "previousEnd",
      "periodEnd",
      "calendarQuarter",
      "heldOut",
      "measure",
      level,
      "levelSe",
      "levelStores",
      "change",
      "changeSe",
      "pairs",
      "changeStatus",
      "segmentGap",
      "reported",
      "dayZero",
      "window",
      "windowFrom",
      "windowTo",
      "returned",
      "returnOwn",
      "marketAdjusted",
      "dividends",
      "returnMissing",
      "inEstimate",
      "inPooled",
      "leftOut",
      "knowledge",
      "priceSource",
      "priceDate",
      "marketSource",
      ...PROVENANCE_COLUMNS,
    ],
    rows,
    provenance: overview.provenance,
  };
}

function storeCells(store: Store): Row {
  return {
    ticker: store.ticker,
    chain: store.chain,
    store: store.name,
    storeId: store.id,
    state: store.state,
    ownLot: store.ownLot ?? null,
  };
}

function storeRows(
  input: AnalysisInput,
  provenance: Provenance,
  { includeNotes, locale }: ExportTableRequest,
): Table {
  const rows = new Map<string, Row>();
  for (const store of input.stores) {
    const scenes = input.scenes.get(store.id) ?? [];
    const { instrument } = input;
    const ends = quarterEndsOf(input.reference, store);
    const o = storeOccupancy(store, scenes, instrument, ends);
    const used = ownFillScenes(store, scenes, instrument, ends);
    const days = used.map((s) => s.image.capturedAt!.slice(0, 10)).sort();
    const metres = used.map((s) => s.image.resolutionM!);
    rows.set(store.id, {
      ...storeCells(store),
      address: store.address ?? null,
      postcode: store.postcode ?? null,
      lat: round(store.lat, 6),
      lon: round(store.lon, 6),
      osm: store.osm ?? null,
      lotArea: round(store.lot?.areaSqm, 0),
      lotSource: store.lot?.source ?? null,
      lotDate: store.lot?.date ?? null,
      lotChecked: store.lot ? !store.lot.needsCheck : null,
      capacity: round(o.capacity, 0),
      imagesFound: o.images,
      imagesUsed: o.usable,
      excluded: o.leftOut,
      measure: MEASURE_TEXT.fill[locale],
      typicalFill: round(o.typicalFill),
      latestDate: o.latest?.capturedAt ?? null,
      latestCount: o.latest?.count ?? null,
      latestFill: round(o.latest?.fill),
      notes: includeNotes ? (store.notes ?? null) : null,
      ...provenanceCells(provenance, locale),
      imageSource: [
        ...new Set(used.map((s) => sourceName(s.image.label, locale))),
      ].join(" | "),
      capturedFrom: days[0] ?? null,
      capturedTo: days.at(-1) ?? null,
      resolution: metres.length
        ? `${Math.min(...metres).toFixed(2)}-${Math.max(...metres).toFixed(2)}`
        : null,
      notice: used.some((s) => isPilotOnly(s.image))
        ? LIMITATION_TEXT["esri-pilot-only"][locale]
        : null,
    });
  }
  return {
    columns: [
      "ticker",
      "chain",
      "store",
      "storeId",
      "address",
      "state",
      "postcode",
      "lat",
      "lon",
      "osm",
      "lotArea",
      "lotSource",
      "lotDate",
      "lotChecked",
      "ownLot",
      "capacity",
      "imagesFound",
      "imagesUsed",
      "excluded",
      "measure",
      "typicalFill",
      "latestDate",
      "latestCount",
      "latestFill",
      ...(includeNotes ? (["notes"] as const) : []),
      ...PROVENANCE_COLUMNS,
    ],
    rows,
    provenance,
  };
}

/** One row per counted image; one that enters no figure says why. */
function imageRows(
  input: AnalysisInput,
  provenance: Provenance,
  { includeNotes, locale }: ExportTableRequest,
): Table {
  const rows = new Map<string, Row>();
  for (const store of input.stores) {
    const ends = quarterEndsOf(input.reference, store);
    for (const scene of input.scenes.get(store.id) ?? []) {
      const count = sceneCountAt(scene);
      if (scene.status !== "done" || count == null) continue;
      const at = scene.thresholds!.indexOf(scene.standard!);
      const area = scene.outline?.areaSqm;
      const day = scene.image.capturedAt?.slice(0, 10) ?? null;
      rows.set(`${store.id}|${scene.key}`, {
        ...storeCells(store),
        captureDate: day,
        published: scene.image.publishedAt ?? null,
        count,
        countLow: scene.edgeLow?.[at] ?? null,
        countHigh: scene.edgeHigh?.[at] ?? null,
        handCount: scene.review?.handCount ?? null,
        capacity: area ? round(capacityOf(area), 0) : null,
        measure: MEASURE_TEXT.fill[locale],
        fill: area ? round((100 * count) / capacityOf(area)) : null,
        excluded: imageExclusion(scene, store, input.instrument, ends),
        tileCoverage:
          scene.tileCoverage == null
            ? null
            : round(100 * scene.tileCoverage, 1),
        roofMask: scene.roofMask ?? null,
        notes: includeNotes ? (scene.review?.note ?? null) : null,
        ...provenanceCells(provenance, locale),
        imageSource: `${sourceName(scene.image.label, locale)} (${sourceName(scene.image.attribution, locale)})`,
        capturedFrom: day,
        capturedTo: day,
        resolution: scene.image.resolutionM?.toFixed(2) ?? null,
        detector: scene.model ? sourceName(scene.model, locale) : null,
        threshold: scene.standard ?? null,
        notice: isPilotOnly(scene.image)
          ? LIMITATION_TEXT["esri-pilot-only"][locale]
          : null,
      });
    }
  }
  return {
    columns: [
      "ticker",
      "chain",
      "store",
      "storeId",
      "state",
      "ownLot",
      "captureDate",
      "published",
      "count",
      "countLow",
      "countHigh",
      "handCount",
      "capacity",
      "measure",
      "fill",
      "excluded",
      "tileCoverage",
      "roofMask",
      ...(includeNotes ? (["notes"] as const) : []),
      ...PROVENANCE_COLUMNS,
    ],
    rows,
    provenance,
  };
}
