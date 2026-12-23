import { createHash } from "node:crypto";
import { app, type BrowserWindow } from "electron";
import { quarterEndsOf } from "@shared/analysis/assemble";
import { imageExclusion } from "@shared/analysis/admissibility";
import { capacityOf } from "@shared/analysis/fill";
import { outlineId, sceneCountAt, sourceClassOf } from "@shared/image-series";
import type {
  AnalysisOverview,
  ReplicationRequest,
  ReplicationResult,
} from "@shared/types";
import { analysed, type AnalysedInput } from "../analysis/analysis.service";
import { saveWithDialog } from "../io/save-dialog";
import { writeZip } from "../io/zip";
import { requireWatchlist } from "../watchlists/watchlists.service";

/**
 * The replication package: everything research/measurement/fill.py needs to
 * compute the change in fill again from the app's counts, the app's own
 * result to compare it with, and a manifest that says what both rest on.
 *
 * It holds counts, never prices, returns or reported figures. Counts from
 * pilot-only images stay out unless asked for, and the manifest says how
 * many that were.
 */

const QUERY = {
  window: "announcement",
  knowledge: "hindsight",
  measure: "fill",
  includeHeldOut: false,
} as const;

type Cell = string | number | null;

function csv(header: readonly string[], rows: readonly Cell[][]): string {
  const cell = (value: Cell): string => {
    const text = value == null ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [header, ...rows]
    .map((row) => row.map(cell).join(",") + "\n")
    .join("");
}

/** The columns research/measurement/fill.py reads, plus `state`. */
export const IMAGE_COLUMNS = [
  "store",
  "ticker",
  "captured_at",
  "scene",
  "source_class",
  "outline",
  "count",
  "capacity",
  "lat",
  "lon",
  "state",
] as const;

/** One row per image that enters the change in fill, as fill.py takes it. */
export function measurementRows({ input }: AnalysedInput): Cell[][] {
  const rows: Cell[][] = [];
  for (const store of input.stores) {
    const ends = quarterEndsOf(input.reference, store);
    for (const scene of input.scenes.get(store.id) ?? []) {
      if (imageExclusion(scene, store, input.instrument, ends) != null)
        continue;
      rows.push([
        store.id,
        store.ticker,
        scene.image.capturedAt!.slice(0, 10),
        scene.key,
        sourceClassOf(scene.image),
        outlineId(scene.outline!),
        sceneCountAt(scene),
        capacityOf(scene.outline!.areaSqm!),
        store.lat,
        store.lon,
        store.state ?? "",
      ]);
    }
  }
  return rows;
}

/** The app's own change per chain-quarter, in the columns of fill.py's output. */
export function quarterRows({ quarters }: AnalysisOverview): Cell[][] {
  return quarters
    .filter((q) => q.change.value != null)
    .sort(
      (a, b) =>
        a.ticker.localeCompare(b.ticker) ||
        a.periodEnd.localeCompare(b.periodEnd),
    )
    .map((q) => [
      q.ticker,
      q.periodEnd,
      "fill",
      "capacity",
      q.change.n,
      q.change.value,
      q.change.se,
    ]);
}

const README = `Replication package of Grocery Lot Occupancy
============================================

images.csv         one row per store-image that enters the change in fill:
                   the input of research/measurement/fill.py
fiscal_periods.csv the days the fiscal quarters of these chains ended
firm_quarters.csv  the change in fill per chain and fiscal quarter as the
                   app computed it from those rows (percentage points)
manifest.json      detector, threshold, image sources, specification,
                   limitations and the SHA-256 of the tables

To compute the change again, from the repository:

    cd research/measurement
    python3 fill.py --images images.csv --periods fiscal_periods.csv \\
        --out recomputed.csv

recomputed.csv must agree with firm_quarters.csv in pairs and delta. The
app and fill.py share one reference case (tests/reference_vector.json).

The package holds counts only: no share prices, returns or reported
figures. It describes data and is no investment advice.
`;

export interface ReplicationFiles {
  files: Array<{ name: string; data: Buffer }>;
  images: number;
  withheld: number;
}

export async function replicationFiles({
  watchlistId,
  includePilotOnly,
}: Pick<
  ReplicationRequest,
  "watchlistId" | "includePilotOnly"
>): Promise<ReplicationFiles> {
  const query = { watchlistId, ...QUERY };
  const all = await analysed(query);
  const cleared = await analysed(query, { clearedOnly: true });
  const used = includePilotOnly ? all : cleared;
  const rows = measurementRows(used);
  /** Images that enter the figures only because pilot-only ones may. */
  const pilotOnly =
    measurementRows(all).length - measurementRows(cleared).length;
  const withheld = includePilotOnly ? 0 : pilotOnly;
  const overview = used.analysis.overview();
  const { provenance } = overview;
  const tickers = new Set(rows.map((row) => row[1]));
  const periods = [...used.input.reference.periods]
    .filter(([ticker]) => tickers.has(ticker))
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([ticker, ends]) => [...ends].sort().map((end) => [ticker, end]));
  const tables = [
    { name: "images.csv", text: csv(IMAGE_COLUMNS, rows) },
    {
      name: "fiscal_periods.csv",
      text: csv(["ticker", "period_end"], periods),
    },
    {
      name: "firm_quarters.csv",
      text: csv(
        ["ticker", "period_end", "measure", "weights", "pairs", "delta", "se"],
        quarterRows(overview),
      ),
    },
  ];
  const sha256 = (text: string): string =>
    createHash("sha256").update(text).digest("hex");
  const manifest = {
    package: "grocery-lot-occupancy-replication",
    format: 1,
    createdAt: used.input.now,
    appVersion: app.getVersion(),
    synthetic: used.input.synthetic,
    specification: provenance.specification,
    detector: provenance.detector,
    threshold: provenance.threshold,
    customDetector: used.input.customDetector,
    sources: provenance.sources,
    capturedFrom: provenance.capturedFrom,
    capturedTo: provenance.capturedTo,
    limitations: provenance.limitations,
    images: rows.length,
    pilotOnlyImages: includePilotOnly ? pilotOnly : 0,
    withheldPilotOnlyImages: withheld,
    files: tables.map(({ name, text }) => ({ name, sha256: sha256(text) })),
  };
  return {
    files: [
      ...tables.map(({ name, text }) => ({ name, data: Buffer.from(text) })),
      {
        name: "manifest.json",
        data: Buffer.from(JSON.stringify(manifest, null, 2) + "\n"),
      },
      {
        name: "README.txt",
        data: Buffer.from(
          used.input.synthetic
            ? `SYNTHETIC EXAMPLE: every figure in this package is invented.\n\n${README}`
            : README,
        ),
      },
    ],
    images: rows.length,
    withheld,
  };
}

export async function exportReplication(
  window: BrowserWindow | null,
  request: ReplicationRequest,
): Promise<ReplicationResult> {
  const { files, images, withheld } = await replicationFiles(request);
  if (images === 0) return { path: null, images: 0, withheld };
  const { name } = requireWatchlist(request.watchlistId);
  const day = new Date().toISOString().slice(0, 10);
  const path = await saveWithDialog(
    window,
    `${name} - replication ${day}`,
    { name: "ZIP", extension: "zip" },
    writeZip(files),
  );
  return { path, images: path ? images : 0, withheld };
}
