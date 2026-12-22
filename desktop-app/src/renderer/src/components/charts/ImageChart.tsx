import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { ChainQuarter, PriceLine } from "@shared/types";
import { dayMs, type ImagePoint } from "@renderer/lib/analysisView";
import { isoDate, percent, points, signed } from "@renderer/lib/format";
import { ChartTooltip } from "./ChartTooltip";
import { YTick } from "./marks";
import {
  hasPrices,
  LEFT,
  panelLayout,
  PricePanel,
  RIGHT,
  TimeGrid,
  timeScale,
  type ReportMark,
} from "./panels";
import { linearScale, niceAxis } from "./scale";
import { usePointCursor } from "./use-point-cursor";
import { useWidth } from "./use-width";

/** How far from a dot the pointer may be to mean it, pixels. */
const REACH = 40;

/**
 * Fill and share price before there are enough stores for a quarter: every
 * image is a dot, at how much fuller or emptier the lot was than it usually
 * is. It shows what the figures will be made of and is no result itself.
 */
export function ImageChart({
  images,
  names,
  quarters,
  prices,
  years,
  onOpenImage,
}: Readonly<{
  /** Oldest first. */
  images: readonly ImagePoint[];
  /** Store names by id. */
  names: ReadonlyMap<string, string>;
  quarters: readonly ChainQuarter[];
  prices: PriceLine | null;
  years: number | null;
  onOpenImage: (storeId: string, key: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [ref, width] = useWidth<HTMLDivElement>();
  const right = width - RIGHT;
  const view = useMemo(() => {
    const reports = quarters.flatMap((q): ReportMark[] =>
      q.announcement
        ? [{ periodEnd: q.periodEnd, dayZero: dayMs(q.announcement.dayZero) }]
        : [],
    );
    const closes = prices?.points ?? [];
    const ends = [
      ...images.slice(-1).map((i) => i.t),
      ...closes.slice(-1).map(([day]) => dayMs(day)),
    ];
    const x = timeScale(
      Math.min(...images.slice(0, 1).map((i) => i.t - 40 * 86_400_000)),
      Math.max(...ends),
      years,
      right,
    );
    const shown = images.filter((i) => i.t >= x.domain[0]);
    const axis = niceAxis(
      shown.map((i) => i.difference),
      { zero: true, count: 4 },
    );
    const layout = panelLayout(true, hasPrices(prices));
    const y = linearScale(axis.domain, [layout.fill!.bottom, layout.fill!.top]);
    return {
      reports: reports.filter((r) => r.dayZero <= x.domain[1]),
      x,
      y,
      axis,
      shown,
      layout,
    };
  }, [images, quarters, prices, years, right]);
  const { reports, x, y, axis, shown, layout } = view;
  const panel = layout.fill!;
  const nameOf = (point: ImagePoint): string =>
    names.get(point.storeId) ?? point.storeId;
  const cursor = usePointCursor({
    count: shown.length,
    label: t("images.chartLabel"),
    valueText: (index) =>
      [
        nameOf(shown[index]),
        isoDate(shown[index].date),
        `${t("analysis.metric.level")}: ${percent(shown[index].fill, 1)}`,
        `${t("images.usual")}: ${percent(shown[index].typical, 1)}`,
      ].join(". "),
    onOpen: (index) => onOpenImage(shown[index].storeId, shown[index].key),
  });
  const active = cursor.active == null ? null : shown[cursor.active];

  return (
    <div ref={ref} className="relative">
      <div
        {...cursor.props}
        className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const [px, py] = [event.clientX - box.left, event.clientY - box.top];
          let best: number | null = null;
          let distance = REACH;
          shown.forEach((point, index) => {
            const d = Math.hypot(x(point.t) - px, y(point.difference) - py);
            if (d < distance) [best, distance] = [index, d];
          });
          cursor.setActive(best);
        }}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <svg
          width={width}
          height={layout.height}
          className="block text-xs"
          aria-hidden
          data-testid="image-chart"
        >
          <TimeGrid x={x} right={right} bottom={layout.bottom} />
          <text
            x={LEFT}
            y={panel.top - 9}
            className="fill-foreground font-medium"
          >
            {t("chain.panel.images")}
          </text>
          {axis.ticks.map((tick) => (
            <YTick
              key={tick}
              y={y(tick)}
              left={LEFT}
              right={right}
              label={signed(tick, axis.digits)}
              strong={tick === 0}
            />
          ))}
          {shown.map((point, index) => (
            <circle
              key={`${point.storeId} ${point.key}`}
              cx={x(point.t)}
              cy={y(point.difference)}
              r={index === cursor.active ? 6 : 4}
              fill="var(--chart-1)"
              fillOpacity={index === cursor.active ? 1 : 0.6}
              stroke="var(--card)"
              strokeWidth={1}
            />
          ))}
          {layout.price && prices && (
            <PricePanel
              panel={layout.price}
              prices={prices}
              reports={reports}
              x={x}
              right={right}
            />
          )}
        </svg>
      </div>
      {active && (
        <ChartTooltip
          x={x(active.t)}
          top={panel.top}
          width={width}
          title={`${nameOf(active)}, ${isoDate(active.date)}`}
          rows={[
            {
              label: t("analysis.metric.level"),
              value: percent(active.fill, 1),
            },
            { label: t("images.usual"), value: percent(active.typical, 1) },
            { label: t("images.difference"), value: points(active.difference) },
          ]}
          hint={t("images.open")}
        />
      )}
    </div>
  );
}
