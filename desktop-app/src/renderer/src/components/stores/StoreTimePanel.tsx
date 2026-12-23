import { useTranslation } from "react-i18next";
import { Images, RotateCw, ScanSearch } from "lucide-react";
import {
  capturePrecision,
  sourceClassOf,
  type ImageSeries,
  type SeriesScene,
} from "@shared/image-series";
import type { Store } from "@shared/types";
import { ChartFrame, LegendItem } from "@renderer/components/charts/ChartFrame";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { imageLabel } from "@renderer/lib/analysisText";
import { captureDate, num, percent } from "@renderer/lib/format";
import { errorReason } from "@renderer/lib/notify";
import { cn } from "@renderer/lib/utils";
import { SceneReviewForm } from "./SceneReviewForm";
import { seriesPoints, StoreSeriesChart } from "./StoreSeriesChart";

/** What is to be known about one image in a few words. */
function sceneState(
  t: ReturnType<typeof useTranslation>["t"],
  scene: SeriesScene,
  excluded: string | null,
): string {
  if (scene.status !== "done") return t(`series.status.${scene.status}`);
  if (scene.review?.excluded)
    return t(`review.reason.${scene.review.excluded}`);
  return excluded ? t(`exclusion.${excluded}`) : t("series.status.used");
}

/** The images of a store: chart, list, and the review of the chosen one. */
export function StoreTimePanel({
  store,
  watchlistId,
  synthetic,
  series,
  selectedKey,
  onSelect,
  onReload,
  onScan,
  onRetry,
}: Readonly<{
  store: Store;
  watchlistId: string;
  synthetic: boolean;
  series: ImageSeries;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onReload: () => void;
  onScan: (() => void) | null;
  onRetry: (key: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const points = seriesPoints(series, store);
  const selected = points.find((p) => p.scene.key === selectedKey);

  if (series.scenes.length === 0)
    return (
      <EmptyState
        icon={Images}
        title={t(series.discoveredAt ? "series.none" : "series.notLooked")}
        description={t(
          series.discoveredAt ? "series.noneText" : "series.notLookedText",
        )}
        action={
          onScan && (
            <Button onClick={onScan}>
              <ScanSearch />
              {t("series.scan")}
            </Button>
          )
        }
      />
    );

  const table = (
    <Table className="tabular">
      <TableHeader>
        <TableRow>
          <TableHead>{t("series.captured")}</TableHead>
          <TableHead>{t("series.source")}</TableHead>
          <TableHead className="text-right">{t("series.vehicles")}</TableHead>
          <TableHead className="text-right">
            {t("analysis.metric.level")}
          </TableHead>
          <TableHead>{t("series.state")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...points].reverse().map(({ scene, count, fill, excluded }) => (
          <TableRow
            key={scene.key}
            data-state={scene.key === selectedKey ? "selected" : undefined}
          >
            <TableCell className="whitespace-nowrap">
              <Button
                variant="link"
                size="inline"
                aria-current={scene.key === selectedKey || undefined}
                onClick={() => onSelect(scene.key)}
              >
                {scene.image.capturedAt
                  ? captureDate(
                      scene.image.capturedAt,
                      capturePrecision(scene.image),
                    )
                  : t("series.undated")}
              </Button>
            </TableCell>
            <TableCell>
              {t(`series.class.${sourceClassOf(scene.image) ?? "unknown"}`)}
              <span className="block text-xs text-muted-foreground">
                {imageLabel(t, scene.image)}
                {scene.image.resolutionM != null &&
                  ` · ${t("series.resolution", { value: num(scene.image.resolutionM, 2) })}`}
              </span>
            </TableCell>
            <TableCell className="text-right">
              {num(count)}
              {scene.review?.handCount != null && (
                <span className="block text-xs text-muted-foreground">
                  {t("series.byHand", { value: num(scene.review.handCount) })}
                </span>
              )}
            </TableCell>
            <TableCell className="text-right">{percent(fill, 1)}</TableCell>
            <TableCell
              className={cn(
                "text-xs",
                (excluded || scene.status !== "done") &&
                  "text-muted-foreground",
              )}
            >
              {sceneState(t, scene, excluded)}
              {scene.status === "failed" && !synthetic && (
                <Button
                  variant="ghost"
                  size="xs"
                  title={errorReason(scene.error)}
                  onClick={() => onRetry(scene.key)}
                >
                  <RotateCw />
                  {t("common.retry")}
                </Button>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  return (
    <div className="space-y-4">
      <ChartFrame
        className="p-3"
        title={t("series.title")}
        description={
          <>
            {t("series.text")}{" "}
            <span className="group-data-picture/card:hidden">
              {t("series.click")}
            </span>
          </>
        }
        info={
          <>
            <p>{t("series.infoRange")}</p>
            <p>{t("series.infoMoment")}</p>
          </>
        }
        picture={{
          ticker: store.ticker,
          storeId: store.id,
          window: null,
          knowledge: "hindsight",
          measure: "fill",
        }}
        table={table}
        legend={
          <>
            <LegendItem label={t("series.class.orthophoto")}>
              <circle cx={8} cy={6} r={4} fill="var(--chart-1)" />
            </LegendItem>
            <LegendItem label={t("series.class.satellite")}>
              <rect
                x={4}
                y={2}
                width={8}
                height={8}
                rx={1.5}
                fill="var(--chart-1)"
              />
            </LegendItem>
            <LegendItem label={t("series.legendExcluded")}>
              <circle
                cx={8}
                cy={6}
                r={4}
                fill="var(--card)"
                stroke="var(--muted-foreground)"
                strokeWidth={2}
              />
            </LegendItem>
            <LegendItem label={t("series.legendRange")}>
              <path d="M8 1v10" stroke="var(--chart-1)" opacity={0.6} />
            </LegendItem>
          </>
        }
      >
        <StoreSeriesChart
          points={points}
          selectedKey={selectedKey}
          onSelect={onSelect}
        />
      </ChartFrame>
      {selected?.scene.status === "done" && !synthetic && (
        <SceneReviewForm
          key={selected.scene.key}
          watchlistId={watchlistId}
          storeId={store.id}
          scene={selected.scene}
          excluded={selected.excluded}
          asksPresence={selected.ownExcluded === "store-maybe-absent"}
          onSaved={onReload}
        />
      )}
      <div className="rounded-lg border">
        <div className="flex items-center gap-2 px-3 pt-2.5">
          <h3 className="text-sm font-medium">{t("series.images")}</h3>
          <Badge variant="secondary">{num(series.scenes.length)}</Badge>
        </div>
        {table}
      </div>
    </div>
  );
}
