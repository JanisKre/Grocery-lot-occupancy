import { clipboard, ClipboardItem, type BrowserWindow } from "electron";
import sharp from "sharp";
import { APP_NAME } from "@shared/constants";
import { appError } from "@shared/errors";
import { isPilotOnly } from "@shared/imagery-sources";
import {
  EXPORT_PILOT_ONLY,
  type AnalysisQuery,
  type CaptureRequest,
  type Language,
  type PriceSeriesInfo,
  type Provenance,
  type ReturnWindow,
} from "@shared/types";
import { analyse, type AnalysisInput } from "@shared/analysis/assemble";
import { analysed } from "../analysis/analysis.service";
import { saveWithDialog } from "../io/save-dialog";
import { cardPicture, PICTURE_SCALE } from "./card-picture";
import {
  FILE_TEXT,
  LIMITATION_TEXT,
  MEASURE_TEXT,
  WINDOW_TEXT,
  limitsOfCounts,
  sourceName,
} from "./texts";

/**
 * A picture of one card of the page. It gets a footer with what it shows,
 * sources and limitations, so it cannot travel without them.
 */

/** Names listed in one line before "+n". */
const MAX_NAMES = 6;

function listed(names: readonly string[], locale: Language): string {
  if (names.length === 0) return FILE_TEXT.none[locale];
  const more = names.length - MAX_NAMES;
  return `${names.slice(0, MAX_NAMES).join(", ")}${more > 0 ? ` (+${more})` : ""}`;
}

/** Where the prices of the chains come from, one entry per file or answer. */
function priceSources(
  series: readonly PriceSeriesInfo[],
  locale: Language,
): string[] {
  const symbols = new Map<string, string[]>();
  for (const { symbol, sourceName: name, retrievedAt } of series) {
    const source = `${sourceName(name, locale)}, ${retrievedAt.slice(0, 10)}`;
    symbols.set(source, [...(symbols.get(source) ?? []), symbol]);
  }
  return [...symbols].map(
    ([source, of]) =>
      `${of.length > MAX_NAMES ? of.length : of.join(", ")}: ${source}`,
  );
}

export interface PictureFacts {
  /** Chain or store shown. */
  subject: string;
  provenance: Provenance;
  window: ReturnWindow | null;
  /** Series of the chains shown. */
  prices: readonly PriceSeriesInfo[];
}

/** Lines of the footer. */
export function footerLines(
  { subject, provenance: p, window, prices }: PictureFacts,
  locale: Language,
): string[] {
  const text = (key: keyof typeof FILE_TEXT): string => FILE_TEXT[key][locale];
  const decimal = (value: number): string =>
    value.toLocaleString(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const images = p.sources.map(
    (s) =>
      `${sourceName(s.label, locale)} (${s.images.toLocaleString(locale)})`,
  );
  const span = p.capturedFrom
    ? `, ${text("captured")} ${p.capturedFrom} – ${p.capturedTo}`
    : "";
  const metres =
    p.resolutionFrom == null
      ? ""
      : `, ${[...new Set([decimal(p.resolutionFrom), decimal(p.resolutionTo!)])].join("–")} m`;
  const unused = Object.values(p.excluded).reduce((a, b) => a + (b ?? 0), 0);
  const frozen = p.specification.frozen ? "" : ` (${text("notFrozen")})`;
  const limitations =
    window == null ? limitsOfCounts(p.limitations) : p.limitations;
  return [
    ...(p.synthetic ? [LIMITATION_TEXT["synthetic-example"][locale]] : []),
    [
      subject,
      ...(window ? [`${text("returns")}: ${WINDOW_TEXT[window][locale]}`] : []),
      // Without returns there is no report an image could come after.
      ...(p.knowledge && (window || p.knowledge === "known")
        ? [text(p.knowledge)]
        : []),
      ...(p.measure === "fill"
        ? []
        : [`${text("measure")}: ${MEASURE_TEXT[p.measure][locale]}`]),
    ].join(". "),
    `${text("sources")}: ${listed(images, locale)}${span}${metres}; ${text("notUsed")}: ${unused.toLocaleString(locale)}`,
    ...(window
      ? [
          `${text("prices")}: ${listed(priceSources(prices, locale), locale)}. ${text("market")}: ${listed(priceSources(p.market ? [p.market] : [], locale), locale)}`,
        ]
      : []),
    `${text("detector")}: ${p.detector ? sourceName(p.detector, locale) : "–"} @ ${p.threshold == null ? "–" : decimal(p.threshold)}. ${text("specification")}: ${p.specification.version}${frozen}`,
    limitations
      .filter((code) => code !== "synthetic-example")
      .map((code) => LIMITATION_TEXT[code][locale])
      .join(". "),
    `${text("noForecast")} ${APP_NAME}, ${p.computedAt.slice(0, 10)}`,
  ].filter(Boolean);
}

/** Breaks a line at spaces so that it fits `max` characters. */
function wrap(line: string, max: number): string[] {
  const out = [""];
  for (const word of line.split(" ")) {
    const last = out[out.length - 1];
    if (last && last.length + 1 + word.length > max) out.push(word);
    else out[out.length - 1] = last ? `${last} ${word}` : word;
  }
  return out;
}

const escapeXml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Adds the footer below a PNG; `scale` is the display's pixel ratio. */
export async function withFooter(
  png: Buffer,
  lines: readonly string[],
  scale: number,
): Promise<Buffer> {
  const { width, height } = await sharp(png).metadata();
  const size = Math.round(11 * scale);
  const pad = Math.round(10 * scale);
  const step = Math.round(size * 1.45);
  // Average width of a letter in a sans-serif font: a little over half.
  const max = Math.max(20, Math.floor((width - 2 * pad) / (size * 0.56)));
  const text = lines.flatMap((line) => wrap(line, max));
  const footer = 2 * pad + text.length * step;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${footer}"><rect width="100%" height="100%" fill="#ffffff"/>${text
    .map(
      (line, i) =>
        `<text x="${pad}" y="${pad + (i + 1) * step - Math.round(step * 0.3)}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" fill="#1f2937">${escapeXml(line)}</text>`,
    )
    .join("")}</svg>`;
  return sharp(png)
    .extend({ bottom: footer, background: "#ffffff" })
    .composite([{ input: Buffer.from(svg), top: height, left: 0 }])
    .png()
    .toBuffer();
}

/** What the footer says; refuses pilot-only counts nobody asked for. */
export async function pictureFacts(
  request: CaptureRequest,
): Promise<PictureFacts> {
  const { watchlistId, ticker, storeId, window, knowledge } = request;
  const query: AnalysisQuery = {
    watchlistId,
    window: window ?? "announcement",
    knowledge,
    includeHeldOut: false,
    // One store alone has no neighbors and no usual day: as counted.
    measure: storeId ? "fill" : request.measure,
  };
  // Records no pairing: that was done when the card was read.
  const whole = await analysed(query);
  const store = whole.input.stores.find((s) => s.id === storeId);
  const input: AnalysisInput = store
    ? { ...whole.input, stores: [store] }
    : whole.input;
  // Of all chains: a chain is also compared with the others.
  const pilotOnly = input.stores.some((s) =>
    input.scenes
      .get(s.id)
      ?.some((scene) => scene.status === "done" && isPilotOnly(scene.image)),
  );
  if (pilotOnly && !request.includePilotOnly)
    throw appError(
      EXPORT_PILOT_ONLY,
      "the picture would show counts from Esri images.",
    );
  const analysis = store ? analyse(input, query) : whole.analysis;
  const chain = ticker ? analysis.chain(ticker) : null;
  const overview = chain ? null : analysis.overview();
  const { provenance } = chain ?? overview!;
  const { limitations } = provenance;
  const all = FILE_TEXT.allChains[request.locale];
  return {
    subject: store?.name ?? (chain ? `${chain.row.chain} (${ticker})` : all),
    provenance:
      pilotOnly && !limitations.includes("esri-pilot-only")
        ? { ...provenance, limitations: ["esri-pilot-only", ...limitations] }
        : provenance,
    window,
    prices: chain
      ? chain.row.prices
        ? [chain.row.prices]
        : []
      : overview!.chains.flatMap((c) => c.prices ?? []),
  };
}

export async function captureView(
  window: BrowserWindow | null,
  request: CaptureRequest,
): Promise<{ ok: boolean; path: string | null }> {
  if (!window) return { ok: false, path: null };
  const lines = footerLines(await pictureFacts(request), request.locale);
  const card = await cardPicture(window.webContents);
  if (!card) {
    console.warn("No picture: the page marked no card, or several.");
    return { ok: false, path: null };
  }
  const png = await withFooter(card, lines, PICTURE_SCALE);
  if (request.mode === "clipboard") {
    await clipboard.write([
      new ClipboardItem({
        "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }),
      }),
    ]);
    return { ok: true, path: null };
  }
  const path = await saveWithDialog(
    window,
    `lot-occupancy-${new Date().toISOString().slice(0, 10)}`,
    { name: "PNG", extension: "png" },
    png,
  );
  return { ok: path != null, path };
}
