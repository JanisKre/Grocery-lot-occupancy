import { useEffect, useMemo, useState } from "react";
import { Download, LineChart } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { MIN_PAIRS } from "@shared/analysis/fill";
import type {
  AnalysisOverview,
  ChainAnalysis,
  ReturnWindow,
} from "@shared/types";
import { ChartFrame, LegendItem } from "@renderer/components/charts/ChartFrame";
import { hasPrices } from "@renderer/components/charts/panels";
import { ImageChart } from "@renderer/components/charts/ImageChart";
import { ChainChart } from "@renderer/components/charts/ChainChart";
import { MarkLegend } from "@renderer/components/charts/MarkLegend";
import { ReactionScatter } from "@renderer/components/charts/ReactionScatter";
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@renderer/components/ui/tabs";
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
import { QuarterTable } from "@renderer/components/prices/QuarterTable";
import { ScreenerTable } from "@renderer/components/prices/ScreenerTable";
import { VerdictPanel } from "@renderer/components/prices/VerdictPanel";
import { Tiles } from "./Tiles";
import { chainLimits, useNextSteps } from "./useNextSteps";

/** What the app asks, in one sentence, before anything else. */
function Question({
  children,
}: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  return (
    <h2
      className="mb-4 max-w-4xl text-xl leading-snug font-semibold text-balance"
      data-testid="question"
    >
      {children}
    </h2>
  );
}

const YEARS = ["all", "5", "3"] as const;

/** One chain: the four tiles, the answer, fill over price, every quarter. */
function ChainPane({
  analysis,
  window: returnWindow,
  notice,
}: Readonly<{
  analysis: ChainAnalysis;
  /** The window the analysis was computed with. */
  window: ReturnWindow;
  /** The held-out period, if it withholds anything. */
  notice: React.ReactNode;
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
  const { steps, leftOut } = useNextSteps(row, quarters, provenance.market);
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
  };
  const table = (
    <QuarterTable
      quarters={quarters}
      window={returnWindow}
      showThin={showThin}
      pricesOf={() => moves}
      onOpen={open}
    />
  );

  return (
    <div className="space-y-4">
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
      <Tiles
        analysis={analysis}
        window={returnWindow}
        counts={counts}
        steps={steps}
        onOpenQuarter={(periodEnd) => open(ticker, periodEnd)}
      />
      <VerdictPanel
        estimate={row.estimate}
        scope="chain"
        provenance={provenance}
        known={row.quartersKnown}
        limit={chainLimits(row)[0]}
        ticker={row.chain}
        unused={unused}
      >
        {leftOut.length > 0 && (
          <ul
            className="space-y-1 text-xs text-muted-foreground"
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
                    className="mr-3 text-xs"
                    disabled={step.disabled}
                    onClick={step.run}
                  >
                    {step.label}
                  </Button>
                ))}
              </li>
            ))}
          </ul>
        )}
        {notice}
      </VerdictPanel>
      {view || priced ? (
        <ChartFrame
          title={t("chain.chartTitle", { chain: row.chain })}
          description={view && t(`chain.viewText.${view}`)}
          info={
            <>
              <p>{t("chain.infoPanels")}</p>
              <p>{t("chain.infoFill")}</p>
              <p>{t("chain.infoPrice")}</p>
              <p>{t("chain.infoGaps")}</p>
            </>
          }
          picture={picture}
          table={counted ? table : undefined}
          controls={
            <>
              {view && views.length > 1 && (
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={view}
                  aria-label={t("chain.metric")}
                  onValueChange={(value) => {
                    if (value) setChosen(value as ChainView);
                  }}
                >
                  {views.map((value) => (
                    <ToggleGroupItem key={value} value={value} className="px-3">
                      {t(`chain.view.${value}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
              <SelectField
                label={t("chain.range")}
                value={range}
                className="min-w-28"
                onChange={setRange}
                options={YEARS.map((value) => ({
                  value,
                  label:
                    value === "all"
                      ? t("chain.rangeAll")
                      : t("chain.rangeYears", { count: Number(value) }),
                }))}
              />
            </>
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
    </div>
  );
}

/** All chains: the result over them, the newest quarters, the reactions. */
function AllChainsPane({
  overview,
  window: returnWindow,
  onPick,
  notice,
}: Readonly<{
  overview: AnalysisOverview;
  window: ReturnWindow;
  onPick: (ticker: string) => void;
  notice: React.ReactNode;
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
  };
  return (
    <div className="space-y-3">
      <VerdictPanel
        estimate={pooled}
        scope="pooled"
        provenance={provenance}
        known={
          quarters.filter(
            (q) => q.leftOut == null && q.pairs.known >= MIN_PAIRS,
          ).length
        }
      >
        {notice}
      </VerdictPanel>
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
      <ProvenanceStrip provenance={provenance} />
    </div>
  );
}

/**
 * The question of the app and its answer: are a chain's lots fuller than a
 * year ago, and does its share then rise with the report? One chain step by
 * step, or all chains together.
 */
export function LinkPage(): React.JSX.Element {
  const { t } = useTranslation();
  const key = useWatchlistKey();
  const settings = useAnalysisSettings();
  const chosen = useViewStore((s) => s.ticker);
  const set = useViewStore((s) => s.set);
  const [tab, setTab] = useState("chain");

  const query = { watchlistId: key?.split(" ")[0] ?? "", ...settings };
  const { window: returnWindow, knowledge, includeHeldOut } = settings;
  const asked = `${key} ${returnWindow} ${knowledge} ${includeHeldOut}`;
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
    ticker && tab === "chain" ? `${asked} ${ticker}` : null,
    async () => ({
      window: query.window,
      analysis: await window.api.analysisChain({ ...query, ticker: ticker! }),
    }),
  );

  const shown =
    (tab === "chain"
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
  const pane = cn("mt-4 transition-opacity", busy && "opacity-60 delay-150");

  const notice = (
    <HeldOutNotice
      tickers={withheldTickers}
      withheld={withheld}
      study={study.data}
      onOpened={study.reload}
    />
  );
  const name = rows.find((r) => r.ticker === ticker)?.chain ?? "";

  return (
    <div className="mx-auto max-w-[84rem] px-5 py-4">
      <Tabs value={tab} onValueChange={setTab}>
        <div className="flex flex-wrap items-center gap-2">
          {tab === "chain" && ticker && (
            <SelectField
              label={t("table.chain")}
              value={ticker}
              className="max-w-60 min-w-44"
              onChange={(next) => set({ ticker: next })}
              options={rows.flatMap((r) =>
                r.ticker
                  ? [{ value: r.ticker, label: `${r.chain} (${r.ticker})` }]
                  : [],
              )}
            />
          )}
          <TabsList>
            <TabsTrigger value="chain">{t("page.oneChain")}</TabsTrigger>
            <TabsTrigger value="all">{t("page.allChains")}</TabsTrigger>
          </TabsList>
          <span role="status" className="sr-only">
            {busy && t("common.loading")}
          </span>
          <div className="ml-auto flex gap-2">
            <AnalysisControls />
            <HintButton
              variant="outline"
              size="icon-sm"
              side="left"
              aria-label={t("export.button")}
              onClick={() => set({ exportOpen: true })}
            >
              <Download />
            </HintButton>
          </div>
        </div>
        {error != null && (
          <Alert variant="destructive">
            <AlertTitle>{t("analysis.failed")}</AlertTitle>
            <AlertDescription>{errorReason(error)}</AlertDescription>
          </Alert>
        )}

        <TabsContent value="chain" className={pane}>
          {chain.data?.analysis ? (
            <>
              <Question>{t("link.question", { chain: name })}</Question>
              <ChainPane
                key={chain.data.analysis.row.ticker}
                analysis={chain.data.analysis}
                window={chain.data.window}
                notice={notice}
              />
            </>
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
        </TabsContent>
        <TabsContent value="all" className={pane}>
          {overview.data && (
            <>
              <Question>{t("link.questionAll")}</Question>
              <AllChainsPane
                overview={overview.data.analysis}
                window={overview.data.window}
                notice={notice}
                onPick={(next) => {
                  set({ ticker: next });
                  setTab("chain");
                }}
              />
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
