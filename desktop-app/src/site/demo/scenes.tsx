import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { MemoryRouter, NavLink, Route, Routes } from "react-router-dom";
import type { ChainAnalysis, ChainRow } from "@shared/types";
import { ChainChart } from "@renderer/components/charts/ChainChart";
import { ChartFrame } from "@renderer/components/charts/ChartFrame";
import { MarkLegend } from "@renderer/components/charts/MarkLegend";
import { ReactionScatter } from "@renderer/components/charts/ReactionScatter";
import { AppLogo } from "@renderer/components/common/AppLogo";
import { SelectField } from "@renderer/components/common/SelectField";
import { NAV_ITEMS } from "@renderer/components/layout/navigation";
import { LinkPage } from "@renderer/components/link/LinkPage";
import { AnalysisControls } from "@renderer/components/prices/AnalysisControls";
import {
  Statistics,
  VerdictPanel,
} from "@renderer/components/prices/VerdictPanel";
import { StoresPage } from "@renderer/components/stores/StoresPage";
import { StoreView } from "@renderer/components/stores/StoreView";
import { Badge } from "@renderer/components/ui/badge";
import { buttonVariants } from "@renderer/components/ui/button";
import { uiLanguage } from "@renderer/i18n";
import { returnLabel } from "@renderer/lib/analysisText";
import { defaultTicker, reactionPoints } from "@renderer/lib/analysisView";
import type { QuarterPrices } from "@renderer/lib/priceJumps";
import { useQuery } from "@renderer/lib/useQuery";
import { cn } from "@renderer/lib/utils";
import { useAnalysisSettings, useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";
import type { DemoMessage, Scene } from "../protocol";
import { DEMO_TEXTS } from "./texts";

/**
 * The scenes of the project website: parts of the app's own interface on its
 * synthetic example. They arrange components of the renderer and add none.
 */

const QuarterDialog = lazy(async () => ({
  default: (await import("@renderer/components/prices/QuarterDialog"))
    .QuarterDialog,
}));
const StoreDialog = lazy(async () => ({
  default: (await import("@renderer/components/stores/StoreDialog"))
    .StoreDialog,
}));
const ExportDialog = lazy(async () => ({
  default: (await import("@renderer/components/prices/ExportDialog"))
    .ExportDialog,
}));

/** Room for a dialog, so that a small scene does not squeeze it. */
const DIALOG_HEIGHT = 700;
/**
 * Beside a mouse a longer page scrolls inside its frame, so that a dialog,
 * which opens in the middle, is in sight. On a phone, where a finger would
 * get caught in the frame, it is as long as its content.
 */
const WIDE_MAX_HEIGHT = 900;

function tell(message: DemoMessage): void {
  window.parent.postMessage(message, window.location.origin);
}

/** The dialogs a scene can open (layout/AppDialogs has them all). */
function Dialogs(): React.JSX.Element {
  const view = useViewStore();
  const stores = useWatchlistStore((s) => s.active?.stores);
  const store = stores?.find((s) => s.id === view.store?.id);
  return (
    <Suspense fallback={null}>
      {view.quarter && <QuarterDialog {...view.quarter} />}
      {store && view.store && (
        <StoreDialog key={store.id} store={store} tab={view.store.tab} />
      )}
      {view.exportOpen && <ExportDialog />}
    </Suspense>
  );
}

/** Both pages of the app about results and stores, in a slim frame. */
function AppScene(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      <header className="flex items-center gap-3 border-b px-4 py-2">
        <AppLogo className="size-7" />
        {/* The stores page needs the width of a computer. */}
        <nav
          aria-label={DEMO_TEXTS[uiLanguage()].pages}
          className="hidden gap-1 sm:flex"
        >
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  isActive && "bg-accent text-accent-foreground",
                )
              }
            >
              <item.icon />
              {t(item.labelKey)}
            </NavLink>
          ))}
        </nav>
        <Badge variant="warning" className="ml-auto">
          {t("example.badge")}
        </Badge>
      </header>
      <Routes>
        <Route path="/stores" element={<StoresScene />} />
        <Route path="*" element={<LinkPage />} />
      </Routes>
    </>
  );
}

function StoresScene(): React.JSX.Element {
  return (
    <div className="h-[680px]">
      <StoresPage />
    </div>
  );
}

/** One store: its lot, the count, and every dated image of it. */
function CountScene(): React.JSX.Element {
  const store = useWatchlistStore((s) => s.active!.stores[0]);
  return (
    <div className="h-[600px]">
      <StoreView store={store} />
    </div>
  );
}

/** The chain a scene shows, with the list to choose another. */
function useChain(wants: (row: ChainRow) => boolean): {
  analysis: ChainAnalysis | null;
  picker: React.JSX.Element;
} {
  const { t } = useTranslation();
  const key = useWatchlistKey();
  const settings = useAnalysisSettings();
  const chosen = useViewStore((s) => s.ticker);
  const set = useViewStore((s) => s.set);
  const query = {
    watchlistId: useWatchlistStore((s) => s.active!.id),
    ...settings,
  };
  const asked = `${key} ${settings.window} ${settings.knowledge} ${settings.measure}`;
  const overview = useQuery(asked, () => window.api.analysisOverview(query));
  const rows = (overview.data?.chains ?? []).filter(
    (row) => row.ticker != null && wants(row),
  );
  const ticker = chosen ?? defaultTicker(rows);
  const chain = useQuery(ticker && `${asked} ${ticker}`, () =>
    window.api.analysisChain({ ...query, ticker: ticker! }),
  );
  return {
    analysis: chain.data,
    picker: (
      <SelectField
        label={t("table.chain")}
        className="min-w-52"
        value={ticker ?? undefined}
        onChange={(next) => set({ ticker: next })}
        options={rows.map((row) => ({ value: row.ticker!, label: row.chain }))}
      />
    ),
  };
}

const pricesOf = ({ row, provenance }: ChainAnalysis): QuarterPrices => ({
  chain: row.prices,
  market: provenance.market,
});

const pictureOf = (
  ticker: string | null,
  { window, knowledge, measure }: ReturnType<typeof useAnalysisSettings>,
): React.ComponentProps<typeof ChartFrame>["picture"] => ({
  ticker,
  storeId: null,
  window,
  knowledge,
  measure,
});

/** The change in fill against a year earlier, quarter by quarter. */
function CompareScene(): React.JSX.Element {
  const words = DEMO_TEXTS[uiLanguage()];
  const settings = useAnalysisSettings();
  const set = useViewStore((s) => s.set);
  const { analysis, picker } = useChain((row) => row.stores.total >= 30);
  return (
    <div className="space-y-3 p-4">
      {picker}
      {analysis && (
        <ChartFrame
          title={words.compare.replace("{{chain}}", analysis.row.chain)}
          description={words.compareText}
          picture={pictureOf(analysis.row.ticker, settings)}
          legend={
            <MarkLegend metric="change" thin={false} heldOut={false} series />
          }
        >
          <ChainChart
            quarters={analysis.quarters}
            prices={null}
            metric="change"
            measure={analysis.provenance.measure}
            window={settings.window}
            showThin={false}
            years={null}
            moves={pricesOf(analysis)}
            onOpenQuarter={(periodEnd) =>
              set({ quarter: { ticker: analysis.row.ticker!, periodEnd } })
            }
          />
        </ChartFrame>
      )}
    </div>
  );
}

/** The change in fill against the share's move, and what it supports. */
function LinkScene(): React.JSX.Element {
  const { t } = useTranslation();
  const settings = useAnalysisSettings();
  const set = useViewStore((s) => s.set);
  const { analysis, picker } = useChain((row) => row.prices != null);
  const names = useMemo(
    () => new Map(analysis ? [[analysis.row.ticker!, analysis.row.chain]] : []),
    [analysis],
  );
  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {picker}
        <AnalysisControls />
      </div>
      {analysis && (
        <>
          <VerdictPanel
            estimate={analysis.row.estimate}
            scope="chain"
            provenance={analysis.provenance}
            known={analysis.row.quartersKnown}
            limit={analysis.row.limits[0]}
            ticker={analysis.row.chain}
          />
          {reactionPoints(analysis.quarters, false).length > 0 && (
            <ChartFrame
              title={t("scatter.title")}
              description={t("scatter.text", {
                window: returnLabel(
                  t,
                  settings.window,
                  analysis.quarters[0]?.return.marketAdjusted ?? true,
                ),
              })}
              info={<p>{t("scatter.info")}</p>}
              picture={pictureOf(analysis.row.ticker, settings)}
            >
              <ReactionScatter
                quarters={analysis.quarters}
                window={settings.window}
                showThin={false}
                names={names}
                pricesOf={() => pricesOf(analysis)}
                onOpenQuarter={(ticker, periodEnd) =>
                  set({ quarter: { ticker, periodEnd } })
                }
              />
            </ChartFrame>
          )}
          <Statistics estimate={analysis.row.estimate} scope="chain" />
        </>
      )}
    </div>
  );
}

const SCENE_VIEWS: Record<Scene, () => React.JSX.Element> = {
  app: AppScene,
  count: CountScene,
  compare: CompareScene,
  link: LinkScene,
};

/** One scene; tells the page around it how high it is and when it is there. */
export function DemoScene({
  scene,
}: Readonly<{ scene: Scene }>): React.JSX.Element {
  const View = SCENE_VIEWS[scene];
  const content = useRef<HTMLDivElement>(null);
  const dialog = useViewStore(
    (s) => s.quarter != null || s.store != null || s.exportOpen,
  );
  useEffect(() => {
    const element = content.current!;
    const report = (): void => {
      const height =
        window.innerWidth < 640
          ? element.offsetHeight
          : Math.min(element.offsetHeight, WIDE_MAX_HEIGHT);
      tell({
        type: "glo-demo-size",
        height: dialog ? Math.max(height, DIALOG_HEIGHT) : height,
      });
      // The figures are there once a chart, an image or the answer is.
      if (element.querySelector("figure, section"))
        tell({ type: "glo-demo-ready" });
    };
    const observer = new ResizeObserver(report);
    observer.observe(element);
    report();
    return () => observer.disconnect();
  }, [dialog]);
  return (
    <MemoryRouter>
      <div ref={content}>
        <View />
      </div>
      <Dialogs />
    </MemoryRouter>
  );
}
