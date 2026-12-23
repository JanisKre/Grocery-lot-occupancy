import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { capturePrecision } from "@shared/image-series";
import type {
  ChainQuarter,
  FillBasis,
  QuarterAnalysis,
  QuarterStore,
  ReturnWindow,
} from "@shared/types";
import { Watermark } from "@renderer/components/charts/ChartFrame";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { ProvenanceStrip } from "@renderer/components/common/ProvenanceStrip";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Label } from "@renderer/components/ui/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@renderer/components/ui/radio-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import {
  announcementText,
  fillSentence,
  imageLabel,
  leftOutText,
  measureCount,
  measureSentence,
  measureText,
  moveSentence,
  reportText,
  returnLabel,
  whenKnown,
} from "@renderer/lib/analysisText";
import {
  confirmedInQuarter,
  moveText,
  type ConfirmedMove,
  type QuarterPrices,
} from "@renderer/lib/priceJumps";
import { shownMetric } from "@renderer/lib/analysisView";
import { addDays } from "@shared/analysis/dates";
import {
  captureDate,
  isoDate,
  num,
  percent,
  points,
} from "@renderer/lib/format";
import { errorReason, notify } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import { cn } from "@renderer/lib/utils";
import { useAnalysisSettings, useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { ReturnValue } from "./MeasureValue";

/** Stores listed at once; a chain can have thousands. */
const PAGE = 100;

/** How much of the quarter was known in time, and whether it counts. */
function Basis({
  quarter,
  window,
}: Readonly<{
  quarter: ChainQuarter;
  window: ReturnWindow;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const { all, known } = quarter.pairs;
  const own = leftOutText(t, quarter, "chain");
  const pooled = own ? null : leftOutText(t, quarter, "pooled");
  const lines = [
    all > 0 &&
      quarter.announcement &&
      t("quarter.knownOf", {
        known: num(known),
        all: num(all),
        when: whenKnown(t, window),
      }),
    own && t("quarter.notUsed", { reason: own }),
    pooled && t("quarter.notUsedPooled", { reason: pooled }),
  ].filter(Boolean);
  return lines.length === 0 ? null : (
    <p className="text-sm font-medium" data-testid="quarter-basis">
      {lines.join(" ")}
    </p>
  );
}

/** The quarter in sentences: the lots, the share, and the market. */
function InWords({
  quarter,
  measure,
  window,
}: Readonly<{
  quarter: ChainQuarter;
  measure: FillBasis;
  window: ReturnWindow;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const sentences = [
    quarter.change.value != null && fillSentence(t, quarter),
    measureSentence(t, measure),
    quarter.return.value != null && moveSentence(t, quarter.return, window),
    window !== "quarter" &&
      quarter.quarterReturn.value != null &&
      moveSentence(t, quarter.quarterReturn, "quarter"),
  ].filter(Boolean);
  return sentences.length === 0 ? null : (
    <p className="text-sm">{sentences.join(" ")}</p>
  );
}

/** How sure the change is: other stores drawn, other weights. */
function Sureness({
  data: { interval, weights, regions },
}: Readonly<{ data: QuarterAnalysis }>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!interval && weights.equal == null) return null;
  const placed = regions.some((r) => r.region !== "unknown");
  const lines = [
    interval &&
      t("quarter.interval", {
        low: points(interval.low),
        high: points(interval.high),
      }),
    weights.equal != null &&
      t(
        weights.region != null
          ? "quarter.weights"
          : placed
            ? "quarter.weightsNoRegion"
            : "quarter.weightsEqual",
        { equal: points(weights.equal), region: points(weights.region) },
      ),
  ].filter(Boolean);
  return (
    <div className="flex items-start gap-1 text-sm" data-testid="sureness">
      <p>{lines.join(" ")}</p>
      {interval && (
        <InfoButton label={t("quarter.surenessTitle")}>
          <p>{t("quarter.intervalInfo", { draws: num(interval.draws) })}</p>
          <p>{t("quarter.weightsInfo")}</p>
        </InfoButton>
      )}
    </div>
  );
}

/** The large moves the user confirmed in it, and the way back. */
function ConfirmedMoves({
  moves,
}: Readonly<{ moves: readonly ConfirmedMove[] }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const set = useViewStore((s) => s.set);
  if (moves.length === 0) return null;
  const { symbol, role } = moves[0];
  return (
    <p className="text-sm" data-testid="confirmed-moves">
      {t("jumps.byYouText", { moves: moves.map(moveText).join("; ") })}{" "}
      <Button
        variant="link"
        size="inline"
        onClick={() => set({ priceJumps: { symbol, role } })}
      >
        {t("jumps.change")}
      </Button>
    </p>
  );
}

/** Several filings fit the quarter: the user says which one is the report. */
function ReportChoice({
  quarter,
  onPicked,
}: Readonly<{
  quarter: ChainQuarter;
  onPicked: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const chosen = quarter.announcement?.accession;
  async function pick(accession: string): Promise<void> {
    try {
      await window.api.pickAnnouncement({
        ticker: quarter.ticker,
        periodEnd: quarter.periodEnd,
        accession,
      });
      onPicked();
    } catch (error) {
      notify.failed(error);
    }
  }
  return (
    <section className="rounded-lg border p-3">
      <h3 className="text-sm font-medium" id="report-choice">
        {t("quarter.choiceTitle")}
      </h3>
      <p className="mb-2 text-xs text-muted-foreground">
        {t("quarter.choiceText")}
      </p>
      <RadioGroup
        aria-labelledby="report-choice"
        value={chosen ?? ""}
        onValueChange={(value) => void pick(value)}
      >
        {quarter.announcementChoices.map((choice) => (
          <Label key={choice.accession} className="gap-2 font-normal">
            <RadioGroupItem value={choice.accession} />
            {announcementText(t, choice)}
            <span className="text-xs text-muted-foreground">
              {t("quarter.dayZero", { date: isoDate(choice.dayZero) })}
            </span>
          </Label>
        ))}
      </RadioGroup>
    </section>
  );
}

/** The images of one store on both legs, used and left out. */
function StoreImages({
  store,
}: Readonly<{ store: QuarterStore }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <ul className="space-y-1 py-1 text-xs">
      {store.images.map((image) => (
        <li
          key={`${image.leg} ${image.key}`}
          className="grid grid-cols-[9rem_7rem_1fr_7rem] gap-3"
        >
          <span className="text-muted-foreground">
            {t(`quarter.leg.${image.leg}`)}
          </span>
          <span className="tabular">
            {captureDate(image.image.capturedAt, capturePrecision(image.image))}
          </span>
          <span>
            {imageLabel(t, image.image)}
            {image.excluded && (
              <span className="text-muted-foreground">
                {" "}
                – {t(`exclusion.${image.excluded}`)}
              </span>
            )}
            <span className="tabular block text-muted-foreground">
              {[
                image.image.publishedAt
                  ? t("quarter.published", {
                      date: isoDate(image.image.publishedAt),
                    })
                  : t("quarter.publishedNever"),
                ...(image.knownBeforeReport === false
                  ? [t("quarter.notKnown")]
                  : []),
              ].join(", ")}
            </span>
          </span>
          <span
            className={cn(
              "tabular text-right",
              image.excluded && "text-muted-foreground line-through",
            )}
          >
            {percent(image.fill, 1)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What one chain-quarter is made of: report, stores, images, dates. */
export function QuarterDialog({
  ticker,
  periodEnd,
}: Readonly<{ ticker: string; periodEnd: string }>): React.JSX.Element {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active);
  const revision = useWatchlistStore((s) => s.revision);
  const touch = useWatchlistStore((s) => s.touch);
  const { set, openStore } = useViewStore();
  const settings = useAnalysisSettings();
  const {
    window: returnWindow,
    knowledge,
    includeHeldOut,
    measure: asked,
  } = settings;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const { data, error } = useQuery(
    `${watchlist?.id} ${revision} ${ticker} ${periodEnd} ${returnWindow} ${knowledge} ${includeHeldOut} ${asked}`,
    () =>
      window.api.analysisQuarter({
        watchlistId: watchlist!.id,
        ...settings,
        ticker,
        periodEnd,
      }),
  );
  const quarter = data?.quarter;
  const measure = data?.provenance.measure ?? "fill";
  const level = shownMetric("level", measure);
  const { data: stored } = useQuery(
    watchlist?.synthetic ? null : `prices ${revision}`,
    () => window.api.priceStatus(),
  );
  const prices: QuarterPrices = {
    chain:
      stored?.series.find((s) => s.role === "chain" && s.symbol === ticker) ??
      null,
    market: data?.provenance.market ?? null,
  };
  const chain =
    watchlist?.stores.find((s) => s.ticker === ticker)?.chain ?? ticker;
  const stores = data
    ? [...data.stores].sort(
        (a, b) =>
          Number(b.change != null) - Number(a.change != null) ||
          Number(b.fill != null) - Number(a.fill != null) ||
          a.name.localeCompare(b.name, undefined, { numeric: true }),
      )
    : [];

  return (
    <Dialog open onOpenChange={(open) => !open && set({ quarter: null })}>
      <DialogContent className="flex max-h-[88vh] max-w-4xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {t("quarter.title", { chain, date: isoDate(periodEnd) })}
            {watchlist?.synthetic && (
              <Badge variant="warning">{t("example.badge")}</Badge>
            )}
            {quarter?.heldOut && (
              <Badge variant="outline">{t("heldOut.badge")}</Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            {quarter
              ? t("quarter.span", {
                  from: isoDate(addDays(quarter.previousEnd, 1)),
                  to: isoDate(quarter.periodEnd),
                  earlier: isoDate(quarter.yearEarlierEnd),
                })
              : t(error ? "analysis.failed" : "common.loading")}
          </DialogDescription>
        </DialogHeader>
        {error != null && (
          <Alert variant="destructive">
            <AlertTitle>{t("analysis.failed")}</AlertTitle>
            <AlertDescription>{errorReason(error)}</AlertDescription>
          </Alert>
        )}
        {data && quarter && (
          <div className="relative -mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
            <Basis quarter={quarter} window={returnWindow} />
            <InWords
              quarter={quarter}
              measure={measure}
              window={returnWindow}
            />
            <ConfirmedMoves moves={confirmedInQuarter(quarter, prices)} />
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-5">
              {[
                [
                  t(`analysis.metric.${level}`),
                  measureText(t, quarter.level, level, true),
                  measureCount(t, quarter.level, "stores"),
                ],
                [
                  t("analysis.metric.change"),
                  measureText(t, quarter.change, "change", true),
                  measureCount(t, quarter.change),
                ],
                [
                  t("analysis.report"),
                  reportText(t, quarter),
                  quarter.announcement &&
                    t(
                      `quarter.dayZeroBasis.${quarter.announcement.dayZeroBasis}`,
                      {
                        date: isoDate(quarter.announcement.dayZero),
                      },
                    ),
                ],
                [
                  returnLabel(t, returnWindow, quarter.return.marketAdjusted),
                  <ReturnValue
                    key="return"
                    measure={quarter.return}
                    prices={prices}
                  />,
                  quarter.return.from &&
                    `${isoDate(quarter.return.from)} – ${isoDate(quarter.return.to)}`,
                ],
                ...(returnWindow === "quarter"
                  ? []
                  : [
                      [
                        returnLabel(
                          t,
                          "quarter",
                          quarter.quarterReturn.marketAdjusted,
                        ),
                        <ReturnValue
                          key="quarter"
                          measure={quarter.quarterReturn}
                          prices={prices}
                        />,
                      ],
                    ]),
              ].map(([label, value, note]) => (
                <div key={label as string}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="tabular font-medium">{value}</dd>
                  {note && (
                    <dd className="text-xs text-muted-foreground">{note}</dd>
                  )}
                </div>
              ))}
            </dl>
            <Sureness data={data} />
            {quarter.announcementChoices.length > 1 && (
              <ReportChoice quarter={quarter} onPicked={touch} />
            )}
            <div className="relative rounded-lg border">
              <Table className="tabular">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("quarter.store")}</TableHead>
                    <TableHead className="text-right">
                      {t("store.capacity")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t(`analysis.metric.${level}`)}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("analysis.metric.change")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("quarter.images")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stores.slice(0, shown).map((store) => {
                    const open = expanded.has(store.storeId);
                    return (
                      <Fragment key={store.storeId}>
                        <TableRow>
                          <TableCell>
                            <Button
                              variant="link"
                              size="inline"
                              onClick={() => openStore(store.storeId)}
                            >
                              {store.name}
                            </Button>
                          </TableCell>
                          <TableCell className="text-right">
                            {num(store.capacity)}
                          </TableCell>
                          <TableCell className="text-right">
                            {level === "against"
                              ? points(store.fill)
                              : percent(store.fill, 1)}
                          </TableCell>
                          <TableCell className="text-right">
                            {points(store.change)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="xs"
                              aria-expanded={open}
                              onClick={() => {
                                const next = new Set(expanded);
                                if (open) next.delete(store.storeId);
                                else next.add(store.storeId);
                                setExpanded(next);
                              }}
                            >
                              {num(
                                store.images.filter((i) => !i.excluded).length,
                              )}
                              {" / "}
                              {num(store.images.length)}
                              <span className="sr-only">
                                {t("quarter.showImages", { name: store.name })}
                              </span>
                              <ChevronRight
                                className={cn(open && "rotate-90")}
                              />
                            </Button>
                          </TableCell>
                        </TableRow>
                        {open && (
                          <TableRow>
                            <TableCell colSpan={5} className="bg-muted/30">
                              <StoreImages store={store} />
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
              {data.provenance.synthetic && <Watermark />}
            </div>
            {stores.length > shown && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShown(shown + PAGE)}
              >
                {t("common.showMore", { count: stores.length - shown })}
              </Button>
            )}
            {measure !== "fill" && (
              <p className="text-xs text-muted-foreground">
                {t("measure.imagesCounted")}
              </p>
            )}
            <ProvenanceStrip provenance={data.provenance} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
