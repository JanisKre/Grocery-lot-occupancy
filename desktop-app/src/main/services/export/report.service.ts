import type { BrowserWindow } from "electron";
import type {
  AnalysisOverview,
  ReportRequest,
  ReportResult,
  Watchlist,
} from "@shared/types";
import { analysed, notePairings } from "../analysis/analysis.service";
import { saveWithDialog } from "../io/save-dialog";
import { requireWatchlist } from "../watchlists/watchlists.service";
import { chainLine, estimateText, quarterLine } from "./figure-lines";
import { FILE_TEXT, LIMITATION_TEXT, MEASURE_TEXT, WINDOW_TEXT } from "./texts";

/**
 * A draft of the methods and results of one watchlist as a Markdown file.
 * Every sentence with a number is written here from the figures the app
 * computed; no AI model takes part, so no number can be invented. The draft
 * is in English, the language of the study. It is a starting point for the
 * owner's own text, not a finished report.
 *
 * Like a table it rests on the images that may leave the app unless asked
 * otherwise, and returns of the held-out period are never in it.
 */

/** Quarters listed per report; older ones are in the table export. */
const MAX_QUARTERS = 40;

export function reportMarkdown(
  watchlist: Pick<Watchlist, "name" | "stores" | "synthetic">,
  overview: AnalysisOverview,
  {
    window,
    knowledge,
    measure,
  }: Pick<ReportRequest, "window" | "knowledge" | "measure">,
): string {
  const { chains, quarters, pooled, provenance } = overview;
  const spec = provenance.specification;
  const listed = quarters
    .filter((q) => q.counted > 0 || q.return.value != null)
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  const bullets = (lines: readonly string[]): string =>
    lines.length > 0 ? lines.map((line) => `- ${line}`).join("\n") : "- none";
  return [
    `# ${watchlist.name}: draft of methods and results`,
    watchlist.synthetic
      ? "**SYNTHETIC EXAMPLE: every figure in this draft is invented.**"
      : null,
    `Written by Grocery Lot Occupancy on ${provenance.computedAt.slice(0, 10)} from the figures on its pages. A draft: check every sentence before you use it.`,
    "## Question",
    "Does the year-over-year change in the parking-lot fill rate of a chain's stores go together with the return of its share around the quarterly report?",
    "## Data",
    bullets([
      `${watchlist.stores.length} stores of ${chains.length} chains`,
      `Images: ${provenance.sources.map((s) => `${s.label}: ${s.images}`).join(", ") || "none"}`,
      `Captured from ${provenance.capturedFrom ?? "n/a"} to ${provenance.capturedTo ?? "n/a"}`,
    ]),
    "## Measurement",
    bullets([
      `Detector ${provenance.detector ?? "n/a"} at threshold ${provenance.threshold ?? "n/a"}`,
      `Measure of fill: ${MEASURE_TEXT[measure].en}`,
      `Return window: ${WINDOW_TEXT[window].en}`,
      knowledge === "known"
        ? "Only images that were public before the report enter a figure."
        : "Every image enters, whenever it became public (hindsight).",
      `Specification ${spec.version}${spec.frozen ? "" : " (not frozen: every result is exploratory)"}`,
    ]),
    "## Results",
    `All chains together: ${estimateText(pooled)}.`,
    "### By chain",
    bullets(chains.map(chainLine)),
    "### By quarter, newest first",
    bullets(listed.slice(0, MAX_QUARTERS).map(quarterLine)),
    listed.length > MAX_QUARTERS
      ? `${listed.length - MAX_QUARTERS} older quarters are in the table export.`
      : null,
    "## Limitations",
    bullets(provenance.limitations.map((code) => LIMITATION_TEXT[code].en)),
    "## Not in this draft",
    bullets([
      "Returns of the held-out period.",
      "Share prices: only returns are written.",
      FILE_TEXT.noForecast.en,
    ]),
  ]
    .filter((part) => part != null)
    .join("\n\n")
    .concat("\n");
}

export async function buildReport(
  request: ReportRequest,
): Promise<{ markdown: string; chains: number }> {
  const { watchlistId, window, knowledge, measure, includePilotOnly } = request;
  const { input, analysis } = await analysed(
    { watchlistId, window, knowledge, measure, includeHeldOut: false },
    { clearedOnly: !includePilotOnly },
  );
  const overview = analysis.overview();
  notePairings(input, overview.quarters);
  return {
    markdown: reportMarkdown(requireWatchlist(watchlistId), overview, request),
    chains: overview.chains.length,
  };
}

export async function exportReport(
  window: BrowserWindow | null,
  request: ReportRequest,
): Promise<ReportResult> {
  const { markdown, chains } = await buildReport(request);
  if (chains === 0) return { path: null };
  const { name } = requireWatchlist(request.watchlistId);
  const day = new Date().toISOString().slice(0, 10);
  const path = await saveWithDialog(
    window,
    `${name} - report draft ${day}`,
    { name: "Markdown", extension: "md" },
    markdown,
  );
  return { path };
}
