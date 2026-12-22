import { useMemo, useState } from "react";
import { Loader2, Play, RotateCw, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { lotEstimated, lotUnanswered } from "@shared/analysis/admissibility";
import type { Store, StorePatch } from "@shared/types";
import { aerialLayer, imageLayer } from "@renderer/components/map/baseLayers";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Progress } from "@renderer/components/ui/progress";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@renderer/components/ui/tabs";
import { capturePrecision } from "@shared/image-series";
import { captureDate, isoDate, num, percent } from "@renderer/lib/format";
import { lotsToCheck, needsLotCheck } from "@renderer/lib/lotCheck";
import { notify } from "@renderer/lib/notify";
import { startAnalysis } from "@renderer/lib/useAnalyse";
import { useOccupancy, withoutFill } from "@renderer/lib/useOccupancy";
import { useQuery } from "@renderer/lib/useQuery";
import { useJobStore, useRunningJob } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import {
  useViewStore,
  type StoreAim,
  type StoreTab,
} from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { LotDrawing } from "./LotDrawing";
import { LotMap } from "./LotMap";
import { NO_DRAFT, StoreLotPanel, type LotDraft } from "./StoreLotPanel";
import { shownOutline } from "./shownOutline";
import { StoreInfoPanel } from "./StoreInfoPanel";
import { openingScene, seriesPoints } from "./StoreSeriesChart";
import { StoreTimePanel } from "./StoreTimePanel";

/**
 * Everything about one store: its lot from above on the left; its images
 * over time, its outline and its origin on the right. Opened from the stores
 * page, the quarter's stores and whatever waits for an answer.
 */
export function StoreDialog({
  store,
  tab,
  aim: openedFor,
}: Readonly<{
  store: Store;
  tab: StoreTab;
  /** What the store is opened for; counts once, when the dialog opens. */
  aim?: StoreAim;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active)!;
  const revision = useWatchlistStore((s) => s.revision);
  const { updateStore, removeStores, touch } = useWatchlistStore.getState();
  const settings = useSettingsStore((s) => s.settings);
  const modelReady = useSettingsStore((s) => s.model?.available ?? false);
  const scan = useJobStore((s) => s.scans[store.id]);
  const jobRunning = useRunningJob() != null;
  const { set, openStore } = useViewStore();
  const occupancy = useOccupancy().byStore.get(store.id);
  const ref = { watchlistId: watchlist.id, storeId: store.id };
  const { synthetic } = watchlist;

  const [aim] = useState(openedFor);
  const [draft, setDraft] = useState<LotDraft>(
    aim === "draw" ? { ...NO_DRAFT, tool: "draw" } : NO_DRAFT,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const series = useQuery(
    `${store.id} ${revision} ${scan?.done} ${scan?.state}`,
    () => window.api.getSeries(ref),
  );
  const scenes = series.data?.scenes ?? [];
  const scene =
    scenes.find((s) => s.key === chosen) ??
    (aim === "confirm"
      ? scenes.find((s) => s.absence === "store-maybe-absent")
      : undefined) ??
    (series.data ? openingScene(series.data, store) : undefined);
  const boxes = useQuery(
    scene?.status === "done"
      ? `${store.id} ${scene.key} ${scene.scannedAt} ${revision}`
      : null,
    () => window.api.sceneBoxes({ ...ref, key: scene!.key }),
    { keep: false },
  );
  const toCheck = useMemo(
    () => lotsToCheck(watchlist.stores.filter((s) => s.id !== store.id)),
    [watchlist.stores, store.id],
  );
  const running = scan?.state === "discovering" || scan?.state === "scanning";
  const editing = draft.tool !== "view";
  const layer =
    scene && !editing
      ? imageLayer(scene.image, settings)
      : aerialLayer(settings);

  async function save(patch: StorePatch): Promise<boolean> {
    try {
      await updateStore(store.id, patch);
      return true;
    } catch (error) {
      notify.failed(error, t("store.saveFailed"));
      return false;
    }
  }

  function startScan(keys?: string[]): void {
    // The analysis brings what is missing: the outline, the model.
    if (!modelReady || !store.lot) {
      startAnalysis([store.id]);
      return;
    }
    void window.api
      .scanSeries({ ...ref, ...(keys ? { keys } : {}) })
      .catch((error: unknown) => notify.failed(error, t("series.scanFailed")));
  }

  const reasons = Map.groupBy(
    series.data ? seriesPoints(series.data, store) : [],
    (p) => (p.scene.status === "done" ? p.ownExcluded : null),
  );
  reasons.delete(null);
  const [most] = [...reasons].sort((a, b) => b[1].length - a[1].length);
  const mainReason =
    occupancy?.counted && most ? t(`exclusion.${most[0]!}`) : null;
  const figures: Array<[string, string, string?]> = [
    [
      t("store.latestFill"),
      percent(occupancy?.latest?.fill),
      occupancy?.latest
        ? isoDate(occupancy.latest.capturedAt)
        : [
            withoutFill(t, occupancy),
            mainReason && t("store.mainReason", { reason: mainReason }),
          ]
            .filter(Boolean)
            .join(", "),
    ],
    [
      t("store.typicalFill"),
      percent(occupancy?.typicalFill),
      t("store.usableImages", {
        count: occupancy?.fillImages ?? 0,
        formatted: num(occupancy?.fillImages ?? 0),
      }),
    ],
    [
      t("store.capacity"),
      occupancy?.capacity
        ? t("store.spaces", { value: num(occupancy.capacity) })
        : num(null),
      occupancy?.capacity ? t("store.estimated") : t("store.noOutline"),
    ],
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && set({ store: null })}>
      <DialogContent className="flex h-[90vh] max-w-[min(84rem,calc(100vw-3rem))] flex-col gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3 border-b px-5 py-4 pr-14">
          <DialogHeader className="min-w-0 flex-1 basis-72">
            <DialogTitle className="flex items-center gap-2">
              <span className="truncate" title={store.name}>
                {store.name}
              </span>
              {!synthetic && needsLotCheck(store) && (
                <Badge variant="warning">
                  {t(
                    lotEstimated(store)
                      ? "occupancy.status.estimated"
                      : lotUnanswered(store)
                        ? "store.leftOut"
                        : "store.checkOutline",
                  )}
                </Badge>
              )}
              {synthetic && (
                <Badge variant="warning">{t("example.badge")}</Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              {[
                store.ticker ? `${store.chain} (${store.ticker})` : store.chain,
                store.address,
                store.state,
              ]
                .filter(Boolean)
                .join(" · ")}
            </DialogDescription>
          </DialogHeader>
          <dl className="tabular flex gap-6">
            {figures.map(([label, value, note]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-semibold">{value}</dd>
                <dd className="text-xs text-muted-foreground">{note}</dd>
              </div>
            ))}
            {occupancy?.leftOut && occupancy.fillImages > 0 && (
              <div className="order-last max-w-44 text-xs text-muted-foreground">
                <dt className="sr-only">{t("table.status")}</dt>
                <dd>
                  {t("store.notInFigures", {
                    reason: t(`exclusion.${occupancy.leftOut}`),
                  })}
                </dd>
              </div>
            )}
          </dl>
          {!synthetic &&
            (running ? (
              <div className="flex items-center gap-2 text-xs" role="status">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {scan.state === "discovering"
                  ? t("series.looking")
                  : t("jobs.images", {
                      done: num(scan.done),
                      total: num(scan.total),
                    })}
                <Progress
                  className="h-2 w-24"
                  aria-label={t("series.scan")}
                  value={scan.total > 0 ? (100 * scan.done) / scan.total : 0}
                />
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    void window.api.cancelScan(ref).catch(notify.failed)
                  }
                >
                  <Square />
                  {t("common.stop")}
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant={scenes.length > 0 ? "outline" : "default"}
                disabled={editing || jobRunning}
                onClick={() => startScan()}
              >
                {scenes.length > 0 ? <RotateCw /> : <Play />}
                {t(scenes.length > 0 ? "series.scanNew" : "hint.analyse")}
              </Button>
            ))}
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[14rem_auto] overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(24rem,36rem)] md:grid-rows-1 md:overflow-hidden">
          <div className="relative min-h-0">
            {synthetic ? (
              <LotDrawing
                fill={
                  (series.data &&
                    seriesPoints(series.data, store).find(
                      (p) => p.scene.key === scene?.key,
                    )?.fill) ??
                  null
                }
                marked
                className="h-full w-full"
              />
            ) : (
              <LotMap
                key={store.id}
                store={store}
                outline={
                  editing
                    ? (draft.polygon ??
                      // Drawn anew over the present one, which shows through.
                      (draft.tool === "draw"
                        ? (store.lot?.polygon ?? null)
                        : null))
                    : (shownOutline(store, scene)?.polygon ?? null)
                }
                layer={layer}
                boxes={boxes.data}
                tool={draft.tool}
                candidates={draft.candidates?.candidates}
                picked={draft.picked}
                onPick={(osm) => {
                  const picked = new Set(draft.picked);
                  if (!picked.delete(osm)) picked.add(osm);
                  setDraft({ ...draft, picked });
                }}
                onOutline={(polygon) =>
                  setDraft({ ...draft, tool: "edit", polygon })
                }
              />
            )}
            {scene && !editing && (
              <p
                className="tabular absolute bottom-6 left-3 z-10 rounded-md border bg-card px-2.5 py-1.5 text-xs shadow"
                data-testid="shown-image"
              >
                {t("lot.shownImage", {
                  date: captureDate(
                    scene.image.capturedAt,
                    capturePrecision(scene.image),
                  ),
                })}
              </p>
            )}
          </div>
          <Tabs
            value={tab}
            onValueChange={(value) => openStore(store.id, value as StoreTab)}
            className="flex min-h-0 flex-col gap-0 md:border-l"
          >
            <TabsList className="mx-4 mt-3 self-start">
              <TabsTrigger value="time">{t("store.tab.time")}</TabsTrigger>
              <TabsTrigger value="lot">{t("store.tab.lot")}</TabsTrigger>
              <TabsTrigger value="sources">
                {t("store.tab.sources")}
              </TabsTrigger>
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <TabsContent value="time" className="mt-0">
                {series.data ? (
                  <StoreTimePanel
                    store={store}
                    watchlistId={watchlist.id}
                    synthetic={synthetic}
                    series={series.data}
                    selectedKey={scene?.key ?? null}
                    onSelect={setChosen}
                    onReload={() => {
                      // An answer changes which image opens first.
                      setChosen(scene?.key ?? null);
                      touch();
                    }}
                    onScan={
                      synthetic || running || jobRunning ? null : startScan
                    }
                    onRetry={(key) => startScan([key])}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground" role="status">
                    {t(series.error ? "series.failed" : "common.loading")}
                  </p>
                )}
              </TabsContent>
              <TabsContent value="lot" className="mt-0">
                <StoreLotPanel
                  store={store}
                  draft={draft}
                  setDraft={setDraft}
                  save={save}
                  loadCandidates={() => window.api.lotCandidates(ref)}
                  readOnly={synthetic}
                  toCheck={toCheck.length}
                  onNext={() => openStore(toCheck[0].id, "lot")}
                />
              </TabsContent>
              <TabsContent value="sources" className="mt-0">
                <StoreInfoPanel
                  store={store}
                  save={save}
                  readOnly={synthetic}
                  onRemove={async () => {
                    set({ store: null, selectedStoreId: null });
                    await removeStores([store.id]);
                  }}
                />
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}
