import { useEffect, useId, useMemo, useState } from "react";
import {
  Download,
  LineChart,
  ListChecks,
  SlidersHorizontal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { MIN_PAIRS } from "@shared/analysis/fill";
import type {
  AnalysisOverview,
  AnalysisQuery,
  ChainAnalysis,
  Provenance,
  ReturnWindow,
} from "@shared/types";
import { AnalyseButton } from "@renderer/components/layout/AnalyseButton";
import { ChartFrame, LegendItem } from "@renderer/components/charts/ChartFrame";
import { hasPrices } from "@renderer/components/charts/panels";
import { ImageChart } from "@renderer/components/charts/ImageChart";
import { ChainChart } from "@renderer/components/charts/ChainChart";
import { MarkLegend } from "@renderer/components/charts/MarkLegend";
import { ReactionScatter } from "@renderer/components/charts/ReactionScatter";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { ProvenanceStrip } from "@renderer/components/common/ProvenanceStrip";
import { SelectField } from "@renderer/components/common/SelectField";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Label } from "@renderer/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { errorReason, notify } from "@renderer/lib/notify";
import { useChainCounts } from "@renderer/lib/useChainCounts";
import { useQuery } from "@renderer/lib/useQuery";
import { cn } from "@renderer/lib/utils";
import { returnLabel } from "@renderer/lib/analysisText";
import {
  defaultTicker,
  fillPoint,
  withheldQuarters,
  chainViews,
  imageTotals,
  mainExclusion,
  imagePoints,
  reactionPoints,
  shownMetric,
  type ChainView,
} from "@renderer/lib/analysisView";
import type { QuarterPrices } from "@renderer/lib/priceJumps";
import { useAnalysisSettings, useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";
import {
  AnalysisControls,
  HeldOutNotice,
} from "@renderer/components/prices/AnalysisControls";
import { OutcomeLinks } from "@renderer/components/outcomes/OutcomeLinks";
import { CrossChecks } from "@renderer/components/prices/CrossChecks";
import { QuarterTable } from "@renderer/components/prices/QuarterTable";
import { Regions } from "@renderer/components/prices/Regions";
import { ScreenerTable } from "@renderer/components/prices/ScreenerTable";
import {
  Reach,
  Statistics,
  VerdictPanel,
} from "@renderer/components/prices/VerdictPanel";
import { LatestQuarter } from "./LatestQuarter";
import { Steps } from "./Steps";
import { chainLimits, useNextSteps } from "./useNextSteps";

/** The entry of the chain list that stands for all of them together. */
const ALL = "*";

/**
 * Everything the answer rests on, closed at first: how it is calculated, the
 * statistics, every quarter, the sources.
 */
function Details({
  open,
  onOpenChange,
  provenance,
  children,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provenance: Provenance;
  children: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const set = useViewStore((s) => s.set);
  return (
    <Disclosure
      title={t("link.details")}
      summary={
        // The limit no figure may be read without stays in sight.
        provenance.limitations.includes("detector-not-validated-us-satellite")
          ? t("limitation.detector-not-validated-us-satellite")
          : t("link.detailsSummary")
      }
      open={open}
      onOpenChange={onOpenChange}
      className="rounded-lg bg-card"
      contentClassName="space-y-5 p-4"
    >
      <div className="flex flex-wrap gap-2">
        <AnalysisControls />
        <Button
          variant="outline"
          size="sm"
          onClick={() => set({ exportOpen: true })}
        >
          <Download />
          {t("export.button")}
        </Button>
      </div>
      {children}
    </Disclosure>
  );
}

/** What the chart shows and over how many years, behind one button. */
function ChartOptions({
  views,
  view,
  onView,
  range,
  onRange,
}: Readonly<{
  views: readonly ChainView[];
  view: ChainView | null;
  onView: (view: ChainView) => void;
  range: (typeof YEARS)[number];
  onRange: (range: (typeof YEARS)[number]) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <HintButton
          variant="ghost"
          size="icon-sm"
          aria-label={t("chart.options")}
        >
          <SlidersHorizontal />
        </HintButton>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-auto space-y-4 p-4 text-sm"
        aria-label={t("chart.options")}
      >
        {view && views.length > 1 && (
          <div className="space-y-1.5">
            <p className="font-medium">{t("chain.metric")}</p>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={view}
              aria-label={t("chain.metric")}
              onValueChange={(value) => {
                if (value) onView(value as ChainView);
              }}
            >
              {views.map((value) => (
                <ToggleGroupItem key={value} value={value} className="px-3">
                  {t(`chain.view.${value}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-range`}>{t("chain.range")}</Label>
          <SelectField
            id={`${id}-range`}
            value={range}
            onChange={onRange}
            options={YEARS.map((value) => ({
              value,
              label:
                value === "all"
                  ? t("chain.rangeAll")
                  : t("chain.rangeYears", { count: Number(value) }),
            }))}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

const YEARS = ["all", "5", "3"] as const;

/** Each step from the parking lot to the share price; asked for on opening. */
function Outcomes({
  query,
  ticker,
}: Readonly<{
  query: AnalysisQuery;
  ticker: string | null;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Disclosure title={t("outcomes.title")} summary={t("outcomes.summary")}>
      <OutcomeLinks query={query} ticker={ticker} />
    </Disclosure>
  );
}

/** One chain: the answer, what it is made of, one chart, then the details. */
function ChainPane({
  analysis,
  query,
  window: returnWindow,
  notice,
  withheld,
  details,
  onDetails,
}: Readonly<{
  analysis: ChainAnalysis;
  /** What the page asks for now. */
  query: AnalysisQuery;
  /** The window the analysis was computed with. */
  window: ReturnWindow;
  /** The held-out period, if it withholds anything. */
  notice: React.ReactNode;
  /** Quarters it withholds. */
  withheld: number;
  /** Whether the details are open. */
  details: boolean;
  onDetails: (open: boolean) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showThin, set, showStore } = useViewStore();
  const stores = useWatchlistStore((s) => s.active?.stores);
  const openExample = useWatchlistStore((s) => s.openExample);
  const [chosen, setChosen] = useState<ChainView | null>(null);
  const [range, setRange] = useState<(typeof YEARS)[number]>("all");
  const { row, quarters, prices, provenance } = analysis;
  const ticker = row.ticker ?? "";
  const open = (_ticker: string, periodEnd: string): void =>
    set({ quarter: { ticker, periodEnd } });
  const moves: QuarterPrices = {
    chain: row.prices,
    market: provenance.market,
  };
  const names = useMemo(
    () => new Map([[ticker, row.chain]]),
    [ticker, row.chain],
  );
  const storeNames = useMemo(
    () => new Map((stores ?? []).map((s) => [s.id, s.name])),
    [stores],
  );
  const images = useMemo(() => imagePoints(analysis.images), [analysis.images]);
  const { views, first } = chainViews(quarters, images, showThin);
  const view = chosen && views.includes(chosen) ? chosen : first;
  const metric = view === "level" ? "level" : "change";
  const answered =
    row.estimate.verdict !== "too-few" ||
    (row.estimate.reason === "window-not-tested" &&
      quarters.some((q) => q.change.value != null));
  const { steps, leftOut } = useNextSteps(
    row,
    quarters,
    provenance.market,
    answered,
  );
  const counts = useChainCounts(row.ticker);
  const unused =
    counts.counted > 0 && imageTotals(provenance).images === 0
      ? {
          vehicles: counts.vehicles,
          images: counts.counted,
          reason: mainExclusion(provenance),
        }
      : undefined;
  const adjusted = quarters[0]?.return.marketAdjusted ?? true;
  const reactions = reactionPoints(quarters, showThin);
  const counted = quarters.some((q) => q.counted > 0);
  const priced = hasPrices(prices);
  const years = range === "all" ? null : Number(range);
  const picture = {
    ticker,
    storeId: null,
    window: returnWindow,
    knowledge: provenance.knowledge ?? "hindsight",
    measure: provenance.measure,
  };
  const table = (
    <QuarterTable
      quarters={quarters}
      measure={provenance.measure}
      window={returnWindow}
      showThin={showThin}
      pricesOf={() => moves}
      onOpen={open}
    />
  );

  const lines = leftOut.length > 0 && (
    <ul
      className="space-y-1 text-sm text-muted-foreground"
      data-testid="left-out"
    >
      {leftOut.map(({ text, steps: ways }) => (
        <li key={text}>
          {text}{" "}
          {ways.map((step) => (
            <Button
              key={step.label}
              variant="link"
              size="inline"
              className="mr-3"
              disabled={step.disabled}
              onClick={step.run}
            >
              {step.label}
            </Button>
          ))}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-6">
      {row.delistedIn != null && (
        <Alert variant="warning" data-testid="delisted">
          <AlertTitle>
            {t("chain.delisted", { chain: row.chain, year: row.delistedIn })}
          </AlertTitle>
          <AlertDescription>
            <p>{t("chain.delistedText", { year: row.delistedIn })}</p>
            {!provenance.synthetic && (
              <Button
                size="sm"
                variant="outline"
                className="mt-1"
                onClick={() => set({ addStores: "chains" })}
              >
                {t("chain.delistedAdd")}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      <VerdictPanel
        estimate={row.estimate}
        scope="chain"
        provenance={provenance}
        known={row.quartersKnown}
        limit={chainLimits(row)[0]}
        ticker={row.chain}
        unused={unused}
      >
        {!answered
          ? lines
          : (leftOut.length > 0 || withheld > 0) &&
            !details && (
              <p className="text-sm text-muted-foreground">
                {t("link.leftOut")}{" "}
                <Button
                  variant="link"
                  size="inline"
                  onClick={() => onDetails(true)}
                >
                  {t("link.seeWhy")}
                </Button>
              </p>
            )}
      </VerdictPanel>
      {answered ? (
        <>
          <LatestQuarter
            analysis={analysis}
            window={returnWindow}
            counts={counts}
            onOpenQuarter={(periodEnd) => open(ticker, periodEnd)}
          />
          <AnalyseButton quiet />
        </>
      ) : (
        <Steps analysis={analysis} counts={counts} steps={steps} />
      )}
      {view || priced ? (
        <ChartFrame
          title={t("chain.chartTitle", { chain: row.chain })}
          description={
            view &&
            [
              t(
                `chain.viewText.${view === "level" ? shownMetric(view, provenance.measure) : view}`,
              ),
              view === "images" &&
                provenance.measure !== "fill" &&
                t("measure.imagesCounted"),
            ]
              .filter(Boolean)
              .join(" ")
          }
          info={
            <>
              <p>{t("chain.infoPanels")}</p>
              <p>{t("chain.infoFill")}</p>
              <p>{t("chain.infoPrice")}</p>
              <p>{t("chain.infoGaps")}</p>
              <p>{t(`measure.help.${provenance.measure}`)}</p>
            </>
          }
          picture={picture}
          table={counted ? table : undefined}
          controls={
            <ChartOptions
              views={views}
              view={view}
              onView={setChosen}
              range={range}
              onRange={setRange}
            />
          }
          legend={
            <>
              {view === "images" ? (
                <LegendItem label={t("legend.image")}>
                  <circle cx={8} cy={6} r={4} fill="var(--chart-1)" />
                </LegendItem>
              ) : (
                view && (
                  <MarkLegend
                    metric={metric}
                    thin={
                      showThin && quarters.some((q) => q[metric].thin != null)
                    }
                    heldOut={quarters.some(
                      (q) => q.heldOut && fillPoint(q[metric], showThin),
                    )}
                    series
                  />
                )
              )}
              {priced && (
                <LegendItem label={t("legend.dayZero")}>
                  <path d="M8 11l4.5 -8h-9z" fill="var(--chart-2)" />
                </LegendItem>
              )}
            </>
          }
        >
          {view === "images" ? (
            <ImageChart
              images={images}
              names={storeNames}
              quarters={quarters}
              prices={prices}
              years={years}
              onOpenImage={(storeId, key) => {
                showStore(storeId, key);
                void navigate("/stores");
              }}
            />
          ) : (
            <ChainChart
              quarters={quarters}
              prices={prices}
              metric={metric}
              measure={provenance.measure}
              window={returnWindow}
              showThin={showThin}
              years={years}
              moves={moves}
              onOpenQuarter={(periodEnd) => open(ticker, periodEnd)}
            />
          )}
          {!priced && (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("chain.pricesBelow")}
            </p>
          )}
          {!view && (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("chain.fillAbove")}
            </p>
          )}
        </ChartFrame>
      ) : (
        !provenance.synthetic && (
          <p className="text-sm text-muted-foreground" data-testid="preview">
            {t("chain.nothingYet")}{" "}
            <Button
              variant="link"
              size="inline"
              onClick={() => void openExample().catch(notify.failed)}
            >
              {t("start.example")}
            </Button>
          </p>
        )
      )}
      {(view || priced || counts.counted > 0) && (
        <Details
          open={details}
          onOpenChange={onDetails}
          provenance={provenance}
        >
          <Statistics estimate={row.estimate} scope="chain" />
          <Reach estimate={row.estimate} scope="chain" />
          {answered && lines}
          {notice}
          {reactions.length > 0 && (
            <ChartFrame
              title={t("scatter.title")}
              description={t("scatter.text", {
                window: returnLabel(t, returnWindow, adjusted),
              })}
              info={<p>{t("scatter.info")}</p>}
              picture={picture}
              table={table}
              legend={
                <MarkLegend
                  metric="change"
                  thin={reactions.some((p) => p.thin)}
                  heldOut={reactions.some((p) => p.heldOut)}
                />
              }
            >
              <ReactionScatter
                quarters={quarters}
                window={returnWindow}
                showThin={showThin}
                names={names}
                pricesOf={() => moves}
                onOpenQuarter={open}
              />
            </ChartFrame>
          )}
          <div className="space-y-2">
            <Outcomes query={query} ticker={ticker} />
            <CrossChecks
              estimate={row.estimate}
              robustness={analysis.robustness}
              scope="chain"
            />
            <Regions regions={analysis.regions} />
          </div>
          {counted && (
            <section className="rounded-lg border bg-card">
              <h2 className="px-4 pt-3 text-sm font-semibold">
                {t("chain.allQuarters")}
              </h2>
              <p className="px-4 pb-2 text-xs text-muted-foreground">
                {t("chain.allQuartersText")}
              </p>
              {table}
            </section>
          )}
          <ProvenanceStrip provenance={provenance} prices={row.prices} />
        </Details>
      )}
    </div>
  );
}

/** All chains: the result over them, the newest quarters, the reactions. */
function AllChainsPane({
  overview,
  query,
  window: returnWindow,
  onPick,
  notice,
  details,
  onDetails,
}: Readonly<{
  overview: AnalysisOverview;
  /** What the page asks for now. */
  query: AnalysisQuery;
  window: ReturnWindow;
  onPick: (ticker: string) => void;
  notice: React.ReactNode;
  details: boolean;
  onDetails: (open: boolean) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { showThin, set } = useViewStore();
  const { chains, quarters, pooled, provenance } = overview;
  const openQuarter = (ticker: string, periodEnd: string): void =>
    set({ quarter: { ticker, periodEnd } });
  const names = useMemo(
    () =>
      new Map(
        chains.flatMap((r) => (r.ticker ? [[r.ticker, r.chain] as const] : [])),
      ),
    [chains],
  );
  const pricesOf = useMemo(() => {
    const byTicker = new Map(chains.map((r) => [r.ticker, r.prices]));
    return (ticker: string): QuarterPrices => ({
      chain: byTicker.get(ticker) ?? null,
      market: provenance.market,
    });
  }, [chains, provenance]);
  const picture = {
    ticker: null,
    storeId: null,
    window: returnWindow,
    knowledge: provenance.knowledge ?? "hindsight",
    measure: provenance.measure,
  };
  return (
    <div className="space-y-6">
      <VerdictPanel
        estimate={pooled}
        scope="pooled"
        provenance={provenance}
        known={
          quarters.filter(
            (q) => q.leftOut == null && q.pairs.known >= MIN_PAIRS,
          ).length
        }
      />
      <ChartFrame
        title={t("screener.title")}
        description={t("screener.text")}
        picture={picture}
      >
        <ScreenerTable
          rows={chains}
          window={returnWindow}
          showThin={showThin}
          market={provenance.market}
          onOpenQuarter={openQuarter}
          onPick={onPick}
        />
      </ChartFrame>
      <Details open={details} onOpenChange={onDetails} provenance={provenance}>
        <Statistics estimate={pooled} scope="pooled" />
        <Reach estimate={pooled} scope="pooled" />
        {notice}
        {reactionPoints(quarters, showThin).length > 0 && (
          <ChartFrame
            title={t("scatter.title")}
            description={t("scatter.textAll", {
              window: returnLabel(
                t,
                returnWindow,
                quarters[0]?.return.marketAdjusted ?? true,
              ),
            })}
            info={<p>{t("scatter.info")}</p>}
            picture={picture}
            table={
              <QuarterTable
                quarters={quarters.filter(
                  (q) => q.change.value != null && q.return.value != null,
                )}
                measure={provenance.measure}
                window={returnWindow}
                showThin={showThin}
                names={names}
                pricesOf={pricesOf}
                onOpen={openQuarter}
              />
            }
            legend={
              <MarkLegend
                metric="change"
                thin={showThin}
                heldOut={quarters.some(
                  (q) => q.heldOut && q.return.value != null,
                )}
              />
            }
          >
            <ReactionScatter
              quarters={quarters}
              window={returnWindow}
              showThin={showThin}
              names={names}
              pricesOf={pricesOf}
              onOpenQuarter={openQuarter}
            />
          </ChartFrame>
        )}
        <div className="space-y-2">
          <Outcomes query={query} ticker={null} />
          <CrossChecks
            estimate={pooled}
            robustness={overview.robustness}
            scope="pooled"
          />
        </div>
        <ProvenanceStrip provenance={provenance} />
      </Details>
    </div>
  );
}

/**
 * The question of the app and its answer: are a chain's lots fuller than a
 * year ago, and does its share then rise with the report? One chain, or all
 * chains together as the last entry of the same list.
 */
export function LinkPage(): React.JSX.Element {
  const { t } = useTranslation();
  const key = useWatchlistKey();
  const settings = useAnalysisSettings();
  const chosen = useViewStore((s) => s.ticker);
  const set = useViewStore((s) => s.set);
  const synthetic = useWatchlistStore((s) => s.active?.synthetic);
  const [all, setAll] = useState(false);
  const [details, setDetails] = useState(false);

  const query = { watchlistId: key?.split(" ")[0] ?? "", ...settings };
  const { window: returnWindow, knowledge, includeHeldOut, measure } = settings;
  const asked = `${key} ${returnWindow} ${knowledge} ${includeHeldOut} ${measure}`;
  // The window goes with its answer: an older answer stays on screen while
  // the next one loads, and must not be read as the new window's.
  const overview = useQuery(key ? asked : null, async () => ({
    window: query.window,
    analysis: await window.api.analysisOverview(query),
  }));
  const study = useQuery("study", () => window.api.studyStatus());

  const rows = overview.data?.analysis.chains ?? [];
  const kept = rows.find((r) => r.ticker != null && r.ticker === chosen);
  const ticker = kept?.ticker ?? defaultTicker(rows);
  // The first chain is kept like a chosen one: which has the most quarters
  // depends on the settings, and a setting must never change the chain.
  useEffect(() => {
    if (ticker && ticker !== chosen) set({ ticker });
  }, [ticker, chosen, set]);
  const chain = useQuery(
    ticker && !all ? `${asked} ${ticker}` : null,
    async () => ({
      window: query.window,
      analysis: await window.api.analysisChain({ ...query, ticker: ticker! }),
    }),
  );

  const shown =
    (!all
      ? chain.data?.analysis?.quarters
      : overview.data?.analysis.quarters) ?? [];
  const withheld = withheldQuarters(shown);
  const withheldTickers = [
    ...new Set(
      shown.filter((q) => q.return.reason === "held-out").map((q) => q.ticker),
    ),
  ];
  const error = overview.error ?? chain.error;
  const busy = overview.loading || chain.loading;
  // The last answer stays while the next one is worked out, but steps back.
  const pane = cn("transition-opacity", busy && "opacity-60 delay-150");

  const notice = (
    <HeldOutNotice
      tickers={withheldTickers}
      withheld={withheld}
      study={study.data}
      onOpened={study.reload}
    />
  );
  const name = rows.find((r) => r.ticker === ticker)?.chain ?? "";

  const several = rows.length > 1;
  const showsThin = useViewStore((s) => s.showThin);
  const changed =
    returnWindow !== "announcement" ||
    knowledge !== "hindsight" ||
    measure !== "fill" ||
    !showsThin;

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          className="text-lg font-semibold text-balance"
          data-testid="question"
        >
          {all
            ? t("link.questionAll")
            : ticker && t("link.question", { chain: name })}
        </h2>
        <div className="flex items-center gap-2">
          {several && (
            <SelectField
              label={t("table.chain")}
              value={all || !ticker ? ALL : ticker}
              className="max-w-72 min-w-52"
              onChange={(next) => {
                setAll(next === ALL);
                if (next !== ALL) set({ ticker: next });
              }}
              options={[
                ...rows.flatMap((r) =>
                  r.ticker
                    ? [{ value: r.ticker, label: `${r.chain} (${r.ticker})` }]
                    : [],
                ),
                { value: ALL, label: t("page.allChains") },
              ]}
            />
          )}
          {rows.length > 0 && !synthetic && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => set({ chains: true })}
            >
              <ListChecks />
              {t("chains.title")}
            </Button>
          )}
        </div>
        <span role="status" className="sr-only">
          {busy && t("common.loading")}
        </span>
      </div>
      {error != null && (
        <Alert variant="destructive">
          <AlertTitle>{t("analysis.failed")}</AlertTitle>
          <AlertDescription>{errorReason(error)}</AlertDescription>
        </Alert>
      )}
      {changed && (
        <p
          className="text-sm text-muted-foreground"
          data-testid="changed-settings"
        >
          {t("controls.changed")}{" "}
          <Button
            variant="link"
            size="inline"
            onClick={() =>
              set({
                window: "announcement",
                knowledge: "hindsight",
                measure: "fill",
                showThin: true,
              })
            }
          >
            {t("controls.reset")}
          </Button>
        </p>
      )}
      <div className={pane}>
        {all ? (
          overview.data && (
            <AllChainsPane
              overview={overview.data.analysis}
              query={query}
              window={overview.data.window}
              notice={notice}
              details={details}
              onDetails={setDetails}
              onPick={(next) => {
                set({ ticker: next });
                setAll(false);
              }}
            />
          )
        ) : chain.data?.analysis ? (
          <ChainPane
            key={chain.data.analysis.row.ticker}
            analysis={chain.data.analysis}
            query={query}
            window={chain.data.window}
            notice={notice}
            withheld={withheld}
            details={details}
            onDetails={setDetails}
          />
        ) : (
          overview.data &&
          !ticker && (
            <EmptyState
              icon={LineChart}
              title={t("page.noListed")}
              description={t("page.noListedText")}
              action={
                <Button onClick={() => set({ addStores: "chains" })}>
                  {t("start.addStores")}
                </Button>
              }
            />
          )
        )}
      </div>
    </div>
  );
}
