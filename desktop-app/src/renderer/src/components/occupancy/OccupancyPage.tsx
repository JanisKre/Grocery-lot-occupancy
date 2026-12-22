import { useMemo, useState } from "react";
import { MapPinned, ScanSearch, SquareParking } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MIN_PAIRS } from "@shared/analysis/fill";
import type { ChainQuarter } from "@shared/types";
import { ChartFrame } from "@renderer/components/charts/ChartFrame";
import { ChainSparkChart } from "@renderer/components/charts/ChainSparkChart";
import { MarkLegend } from "@renderer/components/charts/MarkLegend";
import { niceAxis } from "@renderer/components/charts/scale";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { ProvenanceStrip } from "@renderer/components/common/ProvenanceStrip";
import { SelectField } from "@renderer/components/common/SelectField";
import { Checklist } from "@renderer/components/layout/Checklist";
import { QuarterTable } from "@renderer/components/prices/QuarterTable";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { Label } from "@renderer/components/ui/label";
import { Switch } from "@renderer/components/ui/switch";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import {
  countedLeftOut,
  dayMs,
  fillPoint,
  imageTotals,
  type FillMetric,
} from "@renderer/lib/analysisView";
import { isoDate, num } from "@renderer/lib/format";
import { countingTimeText } from "@renderer/lib/imageryDensity";
import { errorReason, notify } from "@renderer/lib/notify";
import { useOccupancy } from "@renderer/lib/useOccupancy";
import { useQuery } from "@renderer/lib/useQuery";
import { useJobStore, useRunningJob } from "@renderer/store/jobStore";
import { needsLookup } from "@renderer/lib/lotCheck";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";
import { CountingAccuracy } from "./CountingAccuracy";
import { StoreTable } from "./StoreTable";

/** Chains drawn before "show all". */
const FIRST_CHAINS = 9;

/** Chains without a share named before "and more". */
const UNLINKED_SHOWN = 4;

/** How full the lots are: per chain over time, and per store. */
export function OccupancyPage(): React.JSX.Element {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active)!;
  const key = useWatchlistKey();
  const { showThin, set, openStore } = useViewStore();
  const modelReady = useSettingsStore((s) => s.model?.available ?? false);
  const start = useJobStore((s) => s.start);
  const running = useRunningJob() != null;
  const occupancy = useOccupancy();
  const [metric, setMetric] = useState<FillMetric>("level");
  const [range, setRange] = useState("all");
  const [allChains, setAllChains] = useState(false);
  const [asking, setAsking] = useState(false);
  // Fill needs no return: the study's own window, all images.
  const { data, error } = useQuery(key, () =>
    window.api.analysisOverview({
      watchlistId: watchlist.id,
      window: "announcement",
      knowledge: "hindsight",
      includeHeldOut: false,
    }),
  );

  const chains = useMemo(() => {
    const byTicker = new Map<string, ChainQuarter[]>();
    for (const quarter of data?.quarters ?? []) {
      const held = byTicker.get(quarter.ticker);
      if (held) held.push(quarter);
      else byTicker.set(quarter.ticker, [quarter]);
    }
    return (data?.chains ?? [])
      .flatMap((row) => {
        const all = (row.ticker && byTicker.get(row.ticker)) || [];
        // Quarters before the first image have nothing to show here.
        const first = all.findIndex((q) => q.counted > 0);
        return first < 0 ? [] : [{ row, quarters: all.slice(first) }];
      })
      .sort((a, b) => a.row.chain.localeCompare(b.row.chain));
  }, [data]);
  const names = useMemo(
    () => new Map(chains.map((c) => [c.row.ticker!, c.row.chain])),
    [chains],
  );
  const scales = useMemo(() => {
    const quarters = chains.flatMap((c) => c.quarters);
    if (quarters.length === 0) return null;
    const last = Math.max(...quarters.map((q) => dayMs(q.periodEnd)));
    const first = Math.min(...quarters.map((q) => dayMs(q.periodEnd)));
    const from =
      range === "all"
        ? first
        : Math.max(first, last - Number(range) * 365.25 * 86_400_000);
    const inRange = quarters.filter((q) => dayMs(q.periodEnd) >= from);
    const values = inRange.flatMap((q) => {
      const p = fillPoint(q[metric], showThin);
      return p ? [p.value - (p.se ?? 0), p.value + (p.se ?? 0)] : [];
    });
    const pad = (last - from) * 0.03 + 20 * 86_400_000;
    return {
      time: [from - pad, last + pad] as const,
      axis: niceAxis(values, { zero: metric === "change", count: 4 }),
      empty: values.length === 0,
      thin: inRange.some((q) => q[metric].thin != null),
      most: Math.max(0, ...inRange.map((q) => q[metric].n)),
    };
  }, [chains, metric, range, showThin]);
  const shown = allChains ? chains : chains.slice(0, FIRST_CHAINS);
  const counted = watchlist.stores.filter(
    (s) => (occupancy.byStore.get(s.id)?.counted ?? 0) > 0,
  );
  const totals = data ? imageTotals(data.provenance) : null;
  // Counted, but without a share they have no quarters to be charted in.
  const unlinked = (data?.chains ?? []).filter(
    (row) =>
      (row.gap === "no-ticker" || row.gap === "no-fiscal-calendar") &&
      row.stores.counted > 0,
  );
  const leftOut = countedLeftOut(data?.provenance.excluded ?? {});
  const outlines = watchlist.stores.filter((s) => s.lot).length;
  const job = (kind: "outlines" | "scan"): void =>
    void start(kind).catch((e: unknown) => notify.failed(e));

  const figures: Array<[string, string, string]> = [
    [
      t("occupancy.storesCounted"),
      num(counted.length),
      t("occupancy.ofStores", {
        count: watchlist.stores.length,
        formatted: num(watchlist.stores.length),
      }),
    ],
    [
      t("occupancy.outlines"),
      num(outlines),
      t("occupancy.ofStores", {
        count: watchlist.stores.length,
        formatted: num(watchlist.stores.length),
      }),
    ],
    [
      t("occupancy.imagesUsed"),
      num(totals?.images),
      totals
        ? t("occupancy.imagesLeftOut", { value: num(totals.excluded) })
        : "",
    ],
    [
      t("provenance.captured"),
      data?.provenance.capturedFrom
        ? `${data.provenance.capturedFrom.slice(0, 4)}–${data.provenance.capturedTo?.slice(0, 4)}`
        : num(null),
      data?.provenance.capturedTo
        ? t("occupancy.newest", {
            date: isoDate(data.provenance.capturedTo),
          })
        : t("provenance.noImages"),
    ],
  ];

  return (
    <div className="mx-auto max-w-[90rem] space-y-4 p-4">
      <Checklist byStore={occupancy.byStore} />
      <div className="flex flex-wrap items-stretch gap-3">
        <dl className="tabular flex min-w-0 flex-1 flex-wrap gap-x-10 gap-y-3 rounded-lg border bg-card px-4 py-3">
          {figures.map(([label, value, note]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-xl font-semibold">{value}</dd>
              <dd className="text-xs text-muted-foreground">{note}</dd>
            </div>
          ))}
        </dl>
        {!watchlist.synthetic && (
          <div className="flex flex-col justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              // Asked again, OpenStreetMap has no other answer.
              disabled={running || !watchlist.stores.some(needsLookup)}
              onClick={() => job("outlines")}
            >
              <MapPinned />
              {t("occupancy.readOutlines")}
            </Button>
            <Button
              size="sm"
              disabled={running || outlines === 0}
              onClick={() =>
                modelReady ? setAsking(true) : set({ modelWizardOpen: true })
              }
            >
              <ScanSearch />
              {t("occupancy.countAll")}
            </Button>
          </div>
        )}
      </div>
      {error != null && (
        <Alert variant="destructive">
          <AlertTitle>{t("analysis.failed")}</AlertTitle>
          <AlertDescription>{errorReason(error)}</AlertDescription>
        </Alert>
      )}
      {unlinked.length > 0 && (
        <Alert data-testid="unlinked">
          <AlertTitle>{t("occupancy.unlinkedTitle")}</AlertTitle>
          <AlertDescription>
            <ul className="space-y-1">
              {unlinked.slice(0, UNLINKED_SHOWN).map((row) => {
                const store = watchlist.stores.find((s) =>
                  row.ticker
                    ? s.ticker === row.ticker
                    : !s.ticker && s.chain === row.chain,
                );
                return (
                  <li key={`${row.ticker} ${row.chain}`}>
                    {row.chain}
                    {": "}
                    {t(
                      row.ticker
                        ? "limit.calendarCounted"
                        : "limit.noTickerCounted",
                    )}{" "}
                    {!row.ticker && store && (
                      <Button
                        variant="link"
                        size="inline"
                        onClick={() => openStore(store.id, "sources")}
                      >
                        {t("next.no-ticker")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {unlinked.length > UNLINKED_SHOWN && (
              <p>
                {t("occupancy.unlinkedMore", {
                  count: unlinked.length - UNLINKED_SHOWN,
                })}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}
      {data &&
        (scales ? (
          <ChartFrame
            title={t("occupancy.chartTitle")}
            description={t(`occupancy.chartText.${metric}`)}
            info={
              <>
                <p>{t("chain.infoFill")}</p>
                <p>{t("occupancy.infoLevel")}</p>
                <p>{t("series.infoMoment")}</p>
              </>
            }
            picture={{
              ticker: null,
              storeId: null,
              window: null,
              knowledge: "hindsight",
            }}
            controls={
              <>
                <Label className="mr-2 flex h-8 items-center gap-2 text-xs">
                  <Switch
                    checked={showThin}
                    onCheckedChange={(next) => set({ showThin: next })}
                  />
                  {t("controls.showThin")}
                </Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={metric}
                  aria-label={t("chain.metric")}
                  onValueChange={(value) => {
                    if (value === "change" || value === "level")
                      setMetric(value);
                  }}
                >
                  <ToggleGroupItem value="level" className="px-3">
                    {t("chain.metricLevel")}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="change" className="px-3">
                    {t("chain.metricChange")}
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
              !scales.empty && (
                <MarkLegend
                  metric={metric}
                  thin={showThin}
                  heldOut={data.quarters.some((q) => q.heldOut)}
                  series
                />
              )
            }
            table={
              <QuarterTable
                quarters={chains.flatMap((c) => c.quarters)}
                window="announcement"
                showThin={showThin}
                names={names}
                pricesOf={(ticker) => ({
                  chain:
                    chains.find((c) => c.row.ticker === ticker)?.row.prices ??
                    null,
                  market: data.provenance.market,
                })}
                onOpen={(ticker, periodEnd) =>
                  set({ quarter: { ticker, periodEnd } })
                }
              />
            }
          >
            {scales.empty ? (
              <EmptyState
                compact
                icon={SquareParking}
                title={t(`occupancy.tooFew.${metric}`, { needed: MIN_PAIRS })}
                description={t("occupancy.tooFewText", { n: num(scales.most) })}
                action={
                  scales.thin ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => set({ showThin: true })}
                    >
                      {t("controls.showThin")}
                    </Button>
                  ) : (
                    !watchlist.synthetic && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => set({ addStores: "chains" })}
                      >
                        {t("start.addStores")}
                      </Button>
                    )
                  )
                }
              />
            ) : (
              <ul className="grid gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
                {shown.map(({ row, quarters }) => (
                  <li key={row.ticker} className="min-w-0">
                    <h3 className="truncate text-xs font-medium">
                      {row.chain}{" "}
                      <span className="font-normal text-muted-foreground">
                        {t("watchlist.stores", {
                          count: row.stores.counted,
                          formatted: num(row.stores.counted),
                        })}
                      </span>
                    </h3>
                    <ChainSparkChart
                      name={row.chain}
                      quarters={quarters}
                      metric={metric}
                      showThin={showThin}
                      time={scales.time}
                      axis={scales.axis}
                      onOpenQuarter={(periodEnd) =>
                        set({ quarter: { ticker: row.ticker!, periodEnd } })
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
            {!scales.empty && chains.length > shown.length && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 group-data-picture/card:hidden"
                  onClick={() => setAllChains(true)}
                >
                  {t("common.showMore", {
                    count: chains.length - shown.length,
                  })}
                </Button>
                {/* A picture says what it does not show. */}
                <p className="mt-3 hidden text-xs text-muted-foreground group-data-picture/card:block">
                  {t("occupancy.chainsShown", {
                    shown: num(shown.length),
                    total: num(chains.length),
                  })}
                </p>
              </>
            )}
          </ChartFrame>
        ) : leftOut.images > 0 ? (
          <EmptyState
            icon={SquareParking}
            title={t("occupancy.leftOutTitle", {
              count: leftOut.images,
              formatted: num(leftOut.images),
            })}
            description={t("occupancy.leftOutText", {
              reason: t(`exclusion.${leftOut.reason}`),
              n: num(leftOut.most),
            })}
          />
        ) : (
          unlinked.length === 0 && (
            <EmptyState
              icon={SquareParking}
              title={t("occupancy.emptyTitle")}
              description={t("occupancy.emptyText")}
            />
          )
        ))}
      <StoreTable stores={watchlist.stores} byStore={occupancy.byStore} />
      {!watchlist.synthetic && key && counted.length > 0 && (
        <CountingAccuracy watchlistId={watchlist.id} revision={key} />
      )}
      {data && <ProvenanceStrip provenance={data.provenance} />}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        destructive={false}
        title={t("occupancy.countTitle")}
        description={`${t("occupancy.countText", {
          count: outlines,
          formatted: num(outlines),
        })} ${countingTimeText(t, Math.max(1, outlines - counted.length))}`}
        action={t("occupancy.countAll")}
        onConfirm={() => start("scan")}
      />
    </div>
  );
}
