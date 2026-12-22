import { useTranslation } from "react-i18next";
import { MIN_PAIRS } from "@shared/analysis/fill";
import type { ChainQuarter } from "@shared/types";
import {
  lineRuns,
  quarterPoints,
  type FillMetric,
} from "@renderer/lib/analysisView";
import {
  measureCount,
  measureText,
  quarterLabel,
} from "@renderer/lib/analysisText";
import { num, percent, signed } from "@renderer/lib/format";
import { ChartTooltip } from "./ChartTooltip";
import { QuarterMark, YTick } from "./marks";
import {
  linearScale,
  linePath,
  nearestIndex,
  timeTicks,
  type Axis,
} from "./scale";
import { usePointCursor } from "./use-point-cursor";
import { useWidth } from "./use-width";

const LEFT = 42;
const RIGHT = 10;
const TOP = 8;
const PLOT = 110;
const HEIGHT = TOP + PLOT + 20;

/** One chain of the small multiples; all share both axes. */
export function ChainSparkChart({
  name,
  quarters,
  metric,
  showThin,
  time,
  axis,
  onOpenQuarter,
}: Readonly<{
  name: string;
  quarters: readonly ChainQuarter[];
  metric: FillMetric;
  showThin: boolean;
  time: readonly [number, number];
  axis: Axis;
  onOpenQuarter: (periodEnd: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [ref, width] = useWidth<HTMLDivElement>();
  const right = width - RIGHT;
  const points = quarterPoints(quarters, metric, showThin).filter(
    (p) => p.t >= time[0],
  );
  const x = linearScale(time, [LEFT, right]);
  const y = linearScale(axis.domain, [TOP + PLOT, TOP]);
  const describe = (index: number): string => {
    const { quarter } = points[index];
    return `${quarterLabel(t, quarter)}: ${measureText(t, quarter[metric], metric, showThin)}, ${measureCount(t, quarter[metric], metric === "change" ? "pairs" : "stores")}`;
  };
  const cursor = usePointCursor({
    count: points.length,
    label: t("occupancy.chainChart", { chain: name }),
    valueText: describe,
    onOpen: (index) => onOpenQuarter(points[index].quarter.periodEnd),
  });
  const active = cursor.active == null ? null : points[cursor.active];

  return (
    <div ref={ref} className="relative">
      <div
        {...cursor.props}
        className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onPointerMove={(event) => {
          if (points.length === 0) return;
          const box = event.currentTarget.getBoundingClientRect();
          cursor.setActive(
            nearestIndex(
              points.map((p) => x(p.t)),
              event.clientX - box.left,
            ),
          );
        }}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <svg
          width={width}
          height={HEIGHT}
          className="block text-[11px]"
          aria-hidden
        >
          {axis.ticks.map((tick) => (
            <YTick
              key={tick}
              y={y(tick)}
              left={LEFT}
              right={right}
              label={
                metric === "change"
                  ? signed(tick, axis.digits)
                  : percent(tick, axis.digits)
              }
              strong={metric === "change" && tick === 0}
            />
          ))}
          {timeTicks([...time], right - LEFT)
            .filter((tick) => tick.month === 1)
            .map((tick) => (
              <text
                key={tick.t}
                x={x(tick.t)}
                y={HEIGHT - 5}
                textAnchor="middle"
                className="fill-muted-foreground tabular"
              >
                {tick.year}
              </text>
            ))}
          {lineRuns(points).map((run) => (
            <path
              key={run[0].t}
              d={linePath(run.map((p) => [x(p.t), y(p.fill!.value)]))}
              fill="none"
              stroke="var(--chart-1)"
              strokeWidth={2}
            />
          ))}
          {points.map((p, index) =>
            p.fill ? (
              <g key={p.t}>
                {p.fill.se != null && (
                  <line
                    x1={x(p.t)}
                    x2={x(p.t)}
                    y1={y(p.fill.value - p.fill.se)}
                    y2={y(p.fill.value + p.fill.se)}
                    stroke="var(--chart-1)"
                    opacity={0.6}
                  />
                )}
                <QuarterMark
                  x={x(p.t)}
                  y={y(p.fill.value)}
                  thin={p.fill.thin}
                  heldOut={p.quarter.heldOut}
                  size={3.5}
                  active={index === cursor.active}
                />
              </g>
            ) : (
              <line
                key={p.t}
                x1={x(p.t)}
                x2={x(p.t)}
                y1={TOP + PLOT - 5}
                y2={TOP + PLOT}
                stroke="var(--muted-foreground)"
                strokeWidth={1.5}
              />
            ),
          )}
        </svg>
      </div>
      {points.length > 0 && points.every((p) => !p.fill) && (
        <p className="pointer-events-none absolute inset-x-0 top-[3.4rem] pl-10 text-center text-xs text-muted-foreground">
          <span className="bg-card px-1.5">
            {t("occupancy.atMost", {
              n: num(Math.max(...points.map((p) => p.quarter[metric].n))),
              needed: MIN_PAIRS,
            })}
          </span>
        </p>
      )}
      {active && (
        <ChartTooltip
          x={x(active.t)}
          width={width}
          title={quarterLabel(t, active.quarter)}
          rows={[
            {
              label: t(`analysis.metric.${metric}`),
              value: measureText(t, active.quarter[metric], metric, showThin),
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
          ]}
        />
      )}
    </div>
  );
}
