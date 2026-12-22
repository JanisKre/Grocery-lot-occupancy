import { useEffect, useMemo, useState } from "react";
import { Download, LineChart } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MIN_PAIRS } from "@shared/analysis/fill";
import type {
  AnalysisOverview,
  ChainAnalysis,
  ReturnWindow,
} from "@shared/types";
import { ChartFrame, LegendItem } from "@renderer/components/charts/ChartFrame";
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
import { errorReason } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import { cn } from "@renderer/lib/utils";
import { returnLabel } from "@renderer/lib/analysisText";
import {
  defaultTicker,
  fillPoint,
  withheldQuarters,
  type FillMetric,
} from "@renderer/lib/analysisView";
import type { QuarterPrices } from "@renderer/lib/priceJumps";
import { useAnalysisSettings, useViewStore } from "@renderer/store/viewStore";
import { useWatchlistKey } from "@renderer/store/watchlistStore";
import {
  AnalysisControls,
  HeldOutNotice,
  KnownOffNote,
} from "./AnalysisControls";
import { chainLimits, NextSteps } from "./NextSteps";
import { QuarterTable } from "./QuarterTable";
import { ScreenerTable } from "./ScreenerTable";
import { VerdictPanel } from "./VerdictPanel";

/** One chain: verdict, fill over price, reaction, every quarter. */
function ChainView({
  analysis,
  window: returnWindow,
}: Readonly<{
  analysis: ChainAnalysis;
  /** The window the analysis was computed with. */
  window: ReturnWindow;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { showThin, set } = useViewStore();
  const [metric, setMetric] = useState<FillMetric>("change");
  const [range, setRange] = useState("all");
  const { row, quarters, prices, provenance } = analysis;
  const ticker = row.ticker ?? "";
  const open = (_ticker: string, periodEnd: string): void =>
    set({ quarter: { ticker, periodEnd } });
  const latest = quarters.findLast((q) => q.change.value != null) ?? null;
  const moves: QuarterPrices = {
    chain: row.prices,
    market: provenance.market,
  };
  const names = useMemo(
    () => new Map([[ticker, row.chain]]),
    [ticker, row.chain],
  );
  const heldOutShown = quarters.some(
    (q) => q.heldOut && fillPoint(q[metric], showThin),
  );
  const adjusted = quarters[0]?.return.marketAdjusted ?? true;
  const limits = chainLimits(row);
  // What the fill lacks; missing prices or reports leave no gap in it.
  const noFill = limits.find(
    (l) => !["no-prices", "no-report", "prices-incomplete"].includes(l),
  );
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
    <div className="space-y-3">
      <VerdictPanel
        estimate={row.estimate}
        scope="chain"
        window={returnWindow}
        provenance={provenance}
        known={row.quartersKnown}
        latest={latest}
        latestIsNewest={latest === quarters.at(-1)}
        onOpenLatest={() => latest && open(ticker, latest.periodEnd)}
        limit={limits[0]}
        ticker={ticker}
        next={
          <NextSteps row={row} quarters={quarters} market={provenance.market} />
        }
      />
      {(quarters.length > 0 || prices) && (
        <ChartFrame
          title={t("chain.chartTitle", { chain: row.chain })}
          info={
            <>
              <p>{t("chain.infoPanels")}</p>
              <p>{t("chain.infoFill")}</p>
              <p>{t("chain.infoPrice")}</p>
              <p>{t("chain.infoGaps")}</p>
            </>
          }
          picture={picture}
          table={table}
          controls={
            <>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={metric}
                aria-label={t("chain.metric")}
                onValueChange={(value) => {
                  if (value === "change" || value === "level") setMetric(value);
                }}
              >
                <ToggleGroupItem value="change" className="px-3">
                  {t("chain.metricChange")}
                </ToggleGroupItem>
                <ToggleGroupItem value="level" className="px-3">
                  {t("chain.metricLevel")}
                </ToggleGroupItem>
              </ToggleGroup>
              <SelectField
                label={t("chain.range")}
                value={range}
                className="min-w-28"
                onChange={setRange}
                options={["all", "5", "3"].map((value) => ({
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
              <MarkLegend
                metric={metric}
                thin={showThin}
                heldOut={heldOutShown}
                series
              />
              {prices && (
                <LegendItem label={t("legend.dayZero")}>
                  <path d="M8 11l4.5 -8h-9z" fill="var(--chart-2)" />
                </LegendItem>
              )}
            </>
          }
        >
          <ChainChart
            quarters={quarters}
            prices={prices}
            metric={metric}
            window={returnWindow}
            showThin={showThin}
            years={range === "all" ? null : Number(range)}
            moves={moves}
            noFill={t(noFill ? `limit.${noFill}` : "limit.too-few-pairs")}
            onOpenQuarter={(periodEnd) => open(ticker, periodEnd)}
          />
        </ChartFrame>
      )}
      {quarters.length > 0 && (
        <>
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
              pricesOf={() => moves}
              onOpenQuarter={open}
            />
          </ChartFrame>
          <section className="rounded-lg border bg-card">
            <h2 className="px-4 pt-3 text-sm font-semibold">
              {t("chain.allQuarters")}
            </h2>
            <p className="px-4 pb-2 text-xs text-muted-foreground">
              {t("chain.allQuartersText")}
            </p>
            {table}
          </section>
        </>
      )}
      <ProvenanceStrip provenance={provenance} prices={row.prices} />
    </div>
  );
}

/** All chains: the result over them, the newest quarters, the reactions. */
function AllChainsView({
  overview,
  window: returnWindow,
  onPick,
}: Readonly<{
  overview: AnalysisOverview;
  window: ReturnWindow;
  onPick: (ticker: string) => void;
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
        window={returnWindow}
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
            heldOut={quarters.some((q) => q.heldOut && q.return.value != null)}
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
      <ProvenanceStrip provenance={provenance} />
    </div>
  );
}

/**
 * Lots vs. share price: does the change in fill go together with the
 * reaction to the quarterly report? One chain in detail, or all chains.
 */
export function SharePricePage(): React.JSX.Element {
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
  const pane = cn("mt-0 transition-opacity", busy && "opacity-60 delay-150");

  return (
    <div className="mx-auto max-w-[90rem] px-4 py-3">
      <Tabs value={tab} onValueChange={setTab} className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <TabsList>
            <TabsTrigger value="chain">{t("page.oneChain")}</TabsTrigger>
            <TabsTrigger value="all">{t("page.allChains")}</TabsTrigger>
          </TabsList>
          {tab === "chain" && ticker && (
            <SelectField
              label={t("table.chain")}
              value={ticker}
              className="max-w-52 min-w-40"
              onChange={(next) => set({ ticker: next })}
              options={rows.flatMap((r) =>
                r.ticker
                  ? [{ value: r.ticker, label: `${r.chain} (${r.ticker})` }]
                  : [],
              )}
            />
          )}
          <AnalysisControls />
          <span role="status" className="sr-only">
            {busy && t("common.loading")}
          </span>
          <div className="ml-auto">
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
        <KnownOffNote />
        <HeldOutNotice
          tickers={withheldTickers}
          withheld={withheld}
          study={study.data}
          onOpened={study.reload}
        />
        {error != null && (
          <Alert variant="destructive">
            <AlertTitle>{t("analysis.failed")}</AlertTitle>
            <AlertDescription>{errorReason(error)}</AlertDescription>
          </Alert>
        )}

        <TabsContent value="chain" className={pane}>
          {chain.data?.analysis ? (
            <ChainView
              key={chain.data.analysis.row.ticker}
              analysis={chain.data.analysis}
              window={chain.data.window}
            />
          ) : (
            overview.data &&
            !ticker && (
              <EmptyState
                icon={LineChart}
                title={t("page.noListed")}
                description={t("page.noListedText")}
              />
            )
          )}
        </TabsContent>
        <TabsContent value="all" className={pane}>
          {overview.data && (
            <AllChainsView
              overview={overview.data.analysis}
              window={overview.data.window}
              onPick={(next) => {
                set({ ticker: next });
                setTab("chain");
              }}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
