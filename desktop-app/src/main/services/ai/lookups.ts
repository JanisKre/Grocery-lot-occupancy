import type {
  AnalysisOverview,
  ChainAnalysis,
  QuarterAnalysis,
} from "@shared/types";

/**
 * What the assistant may look up beyond the overview it always gets: the
 * detail of one chain or of one chain-quarter of the open watchlist. The
 * model asks in plain lines ("LOOKUP chain KR"), which works with every
 * provider and local model; the main process reads them against the list of
 * chains and quarters that exist, runs them itself and writes the figures
 * into the prompt. A lookup reads and changes nothing, and it goes through
 * the same calculation as the pages, so held-out returns stay withheld.
 */

export type Lookup =
  | { kind: "chain"; ticker: string }
  | { kind: "quarter"; ticker: string; periodEnd: string };

/** Lookups run for one question. */
export const MAX_LOOKUPS = 3;

/** How the model is told to ask; `parseLookups` reads exactly this. */
export const LOOKUP_GRAMMAR = `LOOKUP chain <TICKER>
LOOKUP quarter <TICKER> <YYYY-MM-DD>
NONE`;

const LINE =
  /^\s*LOOKUP\s+(chain|quarter)\s+([A-Za-z0-9.-]{1,12})(?:\s+(\d{4}-\d{2}-\d{2}))?\s*$/i;

/**
 * The lookups a model asked for, in its order, without repeats. Lines that
 * are no lookup, name a chain the watchlist lacks or a quarter the chain
 * lacks are dropped: the model cannot ask for anything that is not there.
 */
export function parseLookups(
  text: string,
  overview: Pick<AnalysisOverview, "chains" | "quarters">,
): Lookup[] {
  const tickers = new Set(overview.chains.flatMap((c) => c.ticker ?? []));
  const quarters = new Set(
    overview.quarters.map((q) => `${q.ticker} ${q.periodEnd}`),
  );
  const found = new Map<string, Lookup>();
  for (const line of text.split(/\r?\n/)) {
    const match = LINE.exec(line);
    if (!match) continue;
    const kind = match[1].toLowerCase();
    const ticker = match[2].toUpperCase();
    const periodEnd = match[3];
    if (!tickers.has(ticker)) continue;
    if (kind === "chain" && !periodEnd)
      found.set(`chain ${ticker}`, { kind: "chain", ticker });
    if (
      kind === "quarter" &&
      periodEnd &&
      quarters.has(`${ticker} ${periodEnd}`)
    )
      found.set(`quarter ${ticker} ${periodEnd}`, {
        kind: "quarter",
        ticker,
        periodEnd,
      });
    if (found.size === MAX_LOOKUPS) break;
  }
  return [...found.values()];
}

/** Numbers to two places, so a figure reads as on the page. */
function compact(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(2)) : v,
  );
}

/** `lines` up to `maxChars`, saying how many were left out. */
function within(lines: readonly string[], maxChars: number): string {
  const out: string[] = [];
  let used = 0;
  for (const line of lines) {
    if (used + line.length + 1 > maxChars - 40) break;
    out.push(line);
    used += line.length + 1;
  }
  if (out.length < lines.length)
    out.push(`(${lines.length - out.length} more lines left out)`);
  return out.join("\n");
}

/** One chain: its cross-checks, regions and every quarter, newest first. */
export function chainLookupText(
  chain: ChainAnalysis,
  quarterLine: (q: ChainAnalysis["quarters"][number]) => string,
  maxChars: number,
): string {
  const { row, robustness, regions, images } = chain;
  return within(
    [
      `Chain ${row.chain} (${row.ticker ?? "no ticker"}): ${images.length} images enter the figures`,
      `Stores by region (in the watchlist / with a same-store pair): ${regions.map((r) => `${r.region} ${r.stores}/${r.paired}`).join(", ") || "none"}`,
      `Cross-checks (placebo shifts, another chain's fill, closing days): ${robustness ? compact(robustness) : "not computed for this window"}`,
      ...[...chain.quarters]
        .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
        .map(quarterLine),
    ],
    maxChars,
  );
}

/** One chain-quarter: its interval, weights and the stores it rests on. */
export function quarterLookupText(
  { quarter, interval, weights, stores }: QuarterAnalysis,
  quarterLine: (q: QuarterAnalysis["quarter"]) => string,
  maxChars: number,
): string {
  const paired = stores.filter((s) => s.change != null);
  const storeLine = (s: (typeof stores)[number]): string => {
    const used = s.images.filter((i) => i.excluded == null);
    const left = s.images.filter((i) => i.excluded != null);
    const reasons = [...new Set(left.map((i) => i.excluded))].join(", ");
    return `${s.name}: fill ${s.fill == null ? "n/a" : `${s.fill.toFixed(1)} %`}, change ${s.change == null ? "n/a" : `${s.change.toFixed(1)} points`}, ${used.length} images used${left.length > 0 ? `, ${left.length} left out (${reasons})` : ""}`;
  };
  return within(
    [
      quarterLine(quarter),
      `95 % interval of the change: ${interval ? compact(interval) : "n/a"}`,
      `Change weighted in other ways: ${compact(weights)}`,
      `${stores.length} stores, ${paired.length} with a same-store pair:`,
      // Stores with a pair first: they are what the change rests on.
      ...[...paired, ...stores.filter((s) => s.change == null)].map(storeLine),
    ],
    maxChars,
  );
}
