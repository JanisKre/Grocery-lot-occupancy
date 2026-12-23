import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type {
  ChainQuarter,
  FillBasis,
  PriceLine,
  ReturnWindow,
} from "@shared/types";
import { percent, signed, signedPercent } from "@renderer/lib/format";
import {
  dayMs,
  lineRuns,
  quarterPoints,
  shownMetric,
  type FillMetric,
} from "@renderer/lib/analysisView";
import {
  leftOutText,
  measureCount,
  measureText,
  quarterLabel,
  quarterSentence,
  reportText,
  returnLabel,
  returnText,
} from "@renderer/lib/analysisText";
import {
  confirmedInQuarter,
  moveText,
  type QuarterPrices,
} from "@renderer/lib/priceJumps";
import { ChartTooltip } from "./ChartTooltip";
import { QuarterMark, YTick } from "./marks";
import {
  hasPrices,
  LEFT,
  panelLayout,
  PricePanel,
  RIGHT,
  TimeGrid,
  timeScale,
} from "./panels";
import { linearScale, linePath, nearestIndex, niceAxis } from "./scale";
import { usePointCursor } from "./use-point-cursor";
import { useWidth } from "./use-width";

/**
 * Fill and share price of one chain: two panels, one time axis, each with
 * its own scale. Above, the change in fill (or the fill) per fiscal quarter
 * with its standard error; below, the closes with the first trading day
 * after each report. A quarter without enough stores stays a gap; a panel
 * without anything to show is left out.
 */
export function ChainChart({
  quarters,
  prices,
  metric,
  measure,
  window: returnWindow,
  showThin,
  years,
  moves,
  onOpenQuarter,
}: Readonly<{
  quarters: readonly ChainQuarter[];
  prices: PriceLine | null;
  metric: FillMetric;
  /** The measure of fill the quarters were computed in. */
  measure: FillBasis;
  window: ReturnWindow;
  showThin: boolean;
  /** Only the last years; null: everything. */
  years: number | null;
  /** The stored series, for the large moves the user confirmed. */
  moves: QuarterPrices;
  onOpenQuarter: (periodEnd: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [ref, width] = useWidth<HTMLDivElement>();
  const right = width - RIGHT;
  const shown = shownMetric(metric, measure);

  const view = useMemo(() => {
    const all = quarterPoints(quarters, metric, showThin);
    const x = timeScale(
      Math.min(...quarters.map((q) => dayMs(q.previousEnd))),
      Math.max(
        ...all.map((p) => Math.max(p.t, p.dayZero ?? 0)),
        ...(prices?.points.slice(-1).map(([day]) => dayMs(day)) ?? []),
      ),
      years,
      right,
    );
    const points = all.filter((p) => p.t >= x.domain[0]);
    const reach = points.flatMap((p) =>
      p.fill
        ? [p.fill.value - (p.fill.se ?? 0), p.fill.value + (p.fill.se ?? 0)]
        : [],
    );
    return {
      points,
      x,
      fill: niceAxis(reach, { zero: shown !== "level", count: 4 }),
      layout: panelLayout(reach.length > 0, hasPrices(prices)),
    };
  }, [quarters, prices, metric, shown, showThin, years, right]);

  const { points, x, layout } = view;
  const upper = layout.fill;
  const yFill = linearScale(
    view.fill.domain,
    upper ? [upper.bottom, upper.top] : [0, 0],
  );
  const cursor = usePointCursor({
    count: points.length,
    label: t("chain.chartLabel"),
    valueText: (index) =>
      [
        quarterSentence(
          t,
          points[index].quarter,
          returnWindow,
          metric,
          showThin,
          measure,
        ),
        ...confirmedInQuarter(points[index].quarter, moves).map(
          (move) => `${t("jumps.byYou")}: ${moveText(move)}`,
        ),
      ].join(". "),
    onOpen: (index) => onOpenQuarter(points[index].quarter.periodEnd),
  });
  const active = cursor.active == null ? null : points[cursor.active];
  const leftOut = active && leftOutText(t, active.quarter, "chain");
  const fillTick = (value: number): string =>
    shown === "level"
      ? percent(value, view.fill.digits)
      : signed(value, view.fill.digits);

  return (
    <div ref={ref} className="relative">
      <div
        {...cursor.props}
        className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const at = event.clientX - box.left;
          cursor.setActive(
            points.length === 0
              ? null
              : nearestIndex(
                  points.map((p) => x(p.t)),
                  at,
                ),
          );
        }}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <svg
          width={width}
          height={layout.height}
          className="block text-xs"
          aria-hidden
          data-testid="chain-chart"
        >
          <TimeGrid x={x} right={right} bottom={layout.bottom} />

          {/* The pointed-at quarter and its report */}
          {active && (
            <>
              {upper && (
                <rect
                  x={Math.max(LEFT, x(dayMs(active.quarter.previousEnd)))}
                  y={upper.top}
                  width={Math.max(
                    1,
                    x(active.t) -
                      Math.max(LEFT, x(dayMs(active.quarter.previousEnd))),
                  )}
                  height={upper.bottom - upper.top}
                  fill="var(--chart-1)"
                  opacity={0.1}
                />
              )}
              {active.dayZero != null && active.dayZero <= x.domain[1] && (
                <line
                  x1={x(active.dayZero)}
                  x2={x(active.dayZero)}
                  y1={(upper ?? layout.price)?.top}
                  y2={layout.bottom}
                  stroke="var(--chart-2)"
                  strokeDasharray="3 3"
                />
              )}
            </>
          )}

          {upper && (
            <>
              <text
                x={LEFT}
                y={upper.top - 9}
                className="fill-foreground font-medium"
              >
                {t(`chain.panel.${shown}`)}
              </text>
              {view.fill.ticks.map((tick) => (
                <YTick
                  key={tick}
                  y={yFill(tick)}
                  left={LEFT}
                  right={right}
                  label={fillTick(tick)}
                  strong={shown !== "level" && tick === 0}
                />
              ))}
              {lineRuns(points).map((run) => (
                <path
                  key={run[0].t}
                  d={linePath(run.map((p) => [x(p.t), yFill(p.fill!.value)]))}
                  fill="none"
                  stroke="var(--chart-1)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              ))}
              {points.map((point, index) => {
                const at = x(point.t);
                if (!point.fill)
                  // No value: a short tick on the lower edge says the quarter is
                  // there; pointing at it says why.
                  return (
                    <line
                      key={point.t}
                      x1={at}
                      x2={at}
                      y1={upper.bottom - 7}
                      y2={upper.bottom}
                      stroke="var(--muted-foreground)"
                      strokeWidth={2}
                      data-gap
                    />
                  );
                const { value, se, thin } = point.fill;
                return (
                  <g key={point.t}>
                    {se != null && (
                      <path
                        d={`M${at - 3} ${yFill(value + se)}h6m-3 0V${yFill(value - se)}m-3 0h6`}
                        stroke="var(--chart-1)"
                        strokeWidth={1.25}
                        opacity={0.75}
                        fill="none"
                      />
                    )}
                    <QuarterMark
                      x={at}
                      y={yFill(value)}
                      thin={thin}
                      heldOut={point.quarter.heldOut}
                      active={index === cursor.active}
                    />
                  </g>
                );
              })}
            </>
          )}

          {layout.price && prices && (
            <PricePanel
              panel={layout.price}
              prices={prices}
              reports={points.flatMap((p) =>
                p.dayZero == null
                  ? []
                  : [{ periodEnd: p.quarter.periodEnd, dayZero: p.dayZero }],
              )}
              active={active?.quarter.periodEnd}
              x={x}
              right={right}
            />
          )}
        </svg>
      </div>
      {active && (
        <ChartTooltip
          x={x(active.t)}
          top={(upper ?? layout.price)?.top}
          width={width}
          title={quarterLabel(t, active.quarter)}
          rows={[
            {
              label: t(`analysis.metric.${shown}`),
              value: measureText(t, active.quarter[metric], shown, showThin),
            },
            {
              label: t(
                metric === "change"
                  ? "analysis.pairsCompared"
                  : "analysis.storesCounted",
              ),
              value: measureCount(
                t,
                active.quarter[metric],
                metric === "change" ? "pairs" : "stores",
              ),
            },
            {
              label: t("analysis.report"),
              value: reportText(t, active.quarter),
            },
            {
              label: returnLabel(
                t,
                returnWindow,
                active.quarter.return.marketAdjusted,
              ),
              value: returnText(t, active.quarter.return),
            },
            ...(active.quarter.return.marketAdjusted &&
            active.quarter.return.own != null
              ? [
                  {
                    label: t("analysis.shareAlone"),
                    value: signedPercent(active.quarter.return.own),
                  },
                ]
              : []),
            ...confirmedInQuarter(active.quarter, moves).map((move) => ({
              label: t("jumps.byYou"),
              value: moveText(move),
            })),
          ]}
          hint={
            active.quarter.heldOut
              ? t("analysis.heldOutQuarter")
              : leftOut
                ? t("quarter.notUsed", { reason: leftOut })
                : t("chain.openHint")
          }
        />
      )}
    </div>
  );
}
