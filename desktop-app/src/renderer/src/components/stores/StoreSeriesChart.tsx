import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { capacityOf } from "@shared/analysis/fill";
import {
  imageExclusion,
  ownFillExclusion,
} from "@shared/analysis/admissibility";
import {
  capturePrecision,
  sceneBandAt,
  sceneCountAt,
  sourceClassOf,
  type ImageSeries,
  type SeriesScene,
} from "@shared/image-series";
import type { ExclusionReason, Store } from "@shared/types";
import { ChartTooltip } from "@renderer/components/charts/ChartTooltip";
import { YTick } from "@renderer/components/charts/marks";
import {
  linearScale,
  nearestIndex,
  niceAxis,
  timeTicks,
} from "@renderer/components/charts/scale";
import { usePointCursor } from "@renderer/components/charts/use-point-cursor";
import { useWidth } from "@renderer/components/charts/use-width";
import { dayMs } from "@renderer/lib/analysisView";
import { imageLabel } from "@renderer/lib/analysisText";
import { captureDate, num, percent } from "@renderer/lib/format";

const LEFT = 46;
const RIGHT = 12;
const TOP = 10;
const PLOT = 150;
const HEIGHT = TOP + PLOT + 24;

/** One image of the series with what is shown of it. */
export interface SeriesPoint {
  scene: SeriesScene;
  count: number | null;
  /** Percent of the outline's capacity at the capture date. */
  fill: number | null;
  band: { low: number; high: number } | null;
  /** Why the image enters no figure; null: it does. */
  excluded: ExclusionReason | null;
  /** Why it is not behind the store's own fill either, which a shared lot
      and a store without a share keep. */
  ownExcluded: ExclusionReason | null;
}

interface SeriesImages {
  scenes: readonly SeriesScene[];
  quarterEnds?: ImageSeries["quarterEnds"];
}

/** Oldest first; images without a date come first of all. */
export function seriesPoints(
  { scenes, quarterEnds }: SeriesImages,
  store: Store,
): SeriesPoint[] {
  return scenes
    .map((scene): SeriesPoint => {
      const count = sceneCountAt(scene);
      const area = scene.outline?.areaSqm;
      const share = area ? 100 / capacityOf(area) : null;
      const band = sceneBandAt(scene);
      return {
        scene,
        count,
        fill: count != null && share != null ? count * share : null,
        band:
          band && share != null
            ? { low: band.low * share, high: band.high * share }
            : null,
        excluded: imageExclusion(scene, store, undefined, quarterEnds),
        ownExcluded: ownFillExclusion(scene, store, undefined, quarterEnds),
      };
    })
    .sort((a, b) =>
      (a.scene.image.capturedAt ?? "").localeCompare(
        b.scene.image.capturedAt ?? "",
      ),
    );
}

/**
 * The image a store opens with: the one behind "latest fill rate"; without
 * any, the newest counted one.
 */
export function openingScene(
  series: SeriesImages,
  store: Store,
): SeriesScene | undefined {
  const points = seriesPoints(series, store);
  return (
    points.findLast((p) => !p.ownExcluded) ??
    points.findLast((p) => p.scene.status === "done")
  )?.scene;
}

/**
 * The fill of one lot in every counted image. Round: orthophoto from a
 * plane; square: satellite. Hollow: the image enters no figure. The
 * whisker is the range of plausible counts, not a confidence interval.
 */
export function StoreSeriesChart({
  points: all,
  selectedKey,
  onSelect,
}: Readonly<{
  points: readonly SeriesPoint[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const [ref, width] = useWidth<HTMLDivElement>();
  const points = useMemo(
    () => all.filter((p) => p.fill != null && p.scene.image.capturedAt),
    [all],
  );
  const time = (p: SeriesPoint): number => dayMs(p.scene.image.capturedAt!);
  const describe = (p: SeriesPoint): string =>
    [
      captureDate(p.scene.image.capturedAt, capturePrecision(p.scene.image)),
      `${t("analysis.metric.level")}: ${percent(p.fill, 1)}`,
      `${t("series.vehicles")}: ${num(p.count)}`,
      ...(p.excluded ? [t(`exclusion.${p.excluded}`)] : []),
    ].join(". ");
  const cursor = usePointCursor({
    count: points.length,
    label: t("series.chartLabel"),
    valueText: (index) => describe(points[index]),
    onOpen: (index) => onSelect(points[index].scene.key),
  });
  if (points.length === 0) return null;

  const right = width - RIGHT;
  const first = time(points[0]);
  const last = time(points[points.length - 1]);
  const pad = Math.max(60 * 86_400_000, (last - first) * 0.04);
  const x = linearScale([first - pad, last + pad], [LEFT, right]);
  const axis = niceAxis(
    points.flatMap((p) => [p.fill!, p.band?.high ?? p.fill!]),
    { zero: true, count: 4 },
  );
  const y = linearScale(axis.domain, [TOP + PLOT, TOP]);
  const active = cursor.active == null ? null : points[cursor.active];

  return (
    <div ref={ref} className="relative">
      <div
        {...cursor.props}
        className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          cursor.setActive(
            nearestIndex(
              points.map((p) => x(time(p))),
              event.clientX - box.left,
            ),
          );
        }}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <svg
          width={width}
          height={HEIGHT}
          className="block text-xs"
          aria-hidden
          data-testid="store-series"
        >
          {axis.ticks.map((tick) => (
            <YTick
              key={tick}
              y={y(tick)}
              left={LEFT}
              right={right}
              label={percent(tick, axis.digits)}
              strong={tick === 0}
            />
          ))}
          {timeTicks(x.domain as [number, number], right - LEFT).map((tick) => (
            <text
              key={tick.t}
              x={x(tick.t)}
              y={HEIGHT - 6}
              textAnchor="middle"
              className="fill-muted-foreground tabular"
            >
              {tick.month === 1
                ? tick.year
                : t("analysis.calendarQuarter", {
                    n: Math.floor(tick.month / 3) + 1,
                  })}
            </text>
          ))}
          {points.map((p, index) => {
            const at = x(time(p));
            const selected = p.scene.key === selectedKey;
            const r = selected || index === cursor.active ? 6 : 4.5;
            const style = {
              fill: p.excluded ? "var(--card)" : "var(--chart-1)",
              stroke: p.excluded
                ? "var(--muted-foreground)"
                : selected
                  ? "var(--foreground)"
                  : "var(--card)",
              strokeWidth: 2,
            };
            return (
              <g key={p.scene.key}>
                {p.band && !p.excluded && (
                  <line
                    x1={at}
                    x2={at}
                    y1={y(p.band.low)}
                    y2={y(p.band.high)}
                    stroke="var(--chart-1)"
                    opacity={0.5}
                  />
                )}
                {sourceClassOf(p.scene.image) === "satellite" ? (
                  <rect
                    x={at - r}
                    y={y(p.fill!) - r}
                    width={2 * r}
                    height={2 * r}
                    rx={1.5}
                    {...style}
                  />
                ) : (
                  <circle cx={at} cy={y(p.fill!)} r={r} {...style} />
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {active && (
        <ChartTooltip
          x={x(time(active))}
          width={width}
          title={captureDate(
            active.scene.image.capturedAt,
            capturePrecision(active.scene.image),
          )}
          rows={[
            {
              label: t("analysis.metric.level"),
              value: percent(active.fill, 1),
            },
            { label: t("series.vehicles"), value: num(active.count) },
            {
              label: t("series.source"),
              value: imageLabel(t, active.scene.image),
            },
          ]}
          hint={active.excluded ? t(`exclusion.${active.excluded}`) : undefined}
        />
      )}
    </div>
  );
}
