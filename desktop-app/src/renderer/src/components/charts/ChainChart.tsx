import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { ChainQuarter, PriceLine, ReturnWindow } from "@shared/types";
import { num, percent, signed, signedPercent } from "@renderer/lib/format";
import {
  dayMs,
  lineRuns,
  quarterPoints,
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
  linearScale,
  linePath,
  nearestIndex,
  niceAxis,
  timeTicks,
} from "./scale";
import { usePointCursor } from "./use-point-cursor";
import { useWidth } from "./use-width";

const LEFT = 52;
const RIGHT = 16;
const FILL = { top: 20, height: 136 };
const PRICE = { top: 186, height: 128 };
const HEIGHT = PRICE.top + PRICE.height + 24;
const DAY = 86_400_000;

/**
 * Fill and share price of one chain: two panels, one time axis, each with
 * its own scale. Above, the change in fill (or the fill) per fiscal quarter
 * with its standard error; below, the closes with the first trading day
 * after each report. A quarter without enough stores stays a gap.
 */
export function ChainChart({
  quarters,
  prices,
  metric,
  window: returnWindow,
  showThin,
  years,
  noFill,
  moves,
  onOpenQuarter,
}: Readonly<{
  quarters: readonly ChainQuarter[];
  prices: PriceLine | null;
  metric: FillMetric;
  window: ReturnWindow;
  showThin: boolean;
  /** Only the last years; null: everything. */
  years: number | null;
  /** Why no quarter has a value, for the empty panel. */
  noFill: string;
  /** The stored series, for the large moves the user confirmed. */
  moves: QuarterPrices;
  onOpenQuarter: (periodEnd: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [ref, width] = useWidth<HTMLDivElement>();
  const right = width - RIGHT;

  const view = useMemo(() => {
    const all = quarterPoints(quarters, metric, showThin);
    const closes = (prices?.points ?? []).map(
      ([day, close]) => [dayMs(day), close] as const,
    );
    const last = Math.max(
      ...all.map((p) => Math.max(p.t, p.dayZero ?? 0)),
      closes.at(-1)?.[0] ?? 0,
    );
    const first = Math.min(
      ...quarters.map((q) => dayMs(q.previousEnd)),
      last - 365 * DAY,
    );
    const from =
      years == null ? first : Math.max(first, last - years * 365.25 * DAY);
    const points = all.filter((p) => p.t >= from);
    const shown = closes.filter(([at]) => at >= from);
    const reach = points.flatMap((p) =>
      p.fill
        ? [p.fill.value - (p.fill.se ?? 0), p.fill.value + (p.fill.se ?? 0)]
        : [],
    );
    return {
      points,
      closes: shown,
      x: linearScale([from, last + 20 * DAY], [LEFT, right]),
      fill: niceAxis(reach, { zero: metric === "change", count: 4 }),
      price: niceAxis(
        shown.map(([, close]) => close),
        { count: 4 },
      ),
    };
  }, [quarters, prices, metric, showThin, years, right]);

  const { points, closes, x } = view;
  const yFill = linearScale(view.fill.domain, [
    FILL.top + FILL.height,
    FILL.top,
  ]);
  const yPrice = linearScale(view.price.domain, [
    PRICE.top + PRICE.height,
    PRICE.top,
  ]);
  const filled = points.some((p) => p.fill);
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
        ),
        ...confirmedInQuarter(points[index].quarter, moves).map(
          (move) => `${t("jumps.byYou")}: ${moveText(move)}`,
        ),
      ].join(". "),
    onOpen: (index) => onOpenQuarter(points[index].quarter.periodEnd),
  });
  const active = cursor.active == null ? null : points[cursor.active];
  const leftOut = active && leftOutText(t, active.quarter, "chain");
  /** Where a report's mark points: the close of its day, else the axis. */
  const reportY = (periodEnd: string): number => {
    const close = prices?.reportCloses[periodEnd];
    return close == null ? PRICE.top + PRICE.height : yPrice(close);
  };
  const withheldFrom = prices?.withheldAfter
    ? x(Math.max(x.domain[0], dayMs(prices.withheldAfter)))
    : null;
  const fillTick = (value: number): string =>
    metric === "change"
      ? signed(value, view.fill.digits)
      : percent(value, view.fill.digits);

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
          height={HEIGHT}
          className="block text-xs"
          aria-hidden
          data-testid="chain-chart"
        >
          {/* Time axis, shared by both panels */}
          {timeTicks(x.domain as [number, number], right - LEFT).map((tick) => (
            <g key={tick.t}>
              <line
                x1={x(tick.t)}
                x2={x(tick.t)}
                y1={FILL.top}
                y2={PRICE.top + PRICE.height}
                stroke="var(--foreground)"
                strokeOpacity={tick.month === 1 ? 0.12 : 0.05}
              />
              <text
                x={x(tick.t)}
                y={HEIGHT - 8}
                textAnchor="middle"
                className="fill-muted-foreground tabular"
              >
                {tick.month === 1
                  ? tick.year
                  : t("analysis.calendarQuarter", {
                      n: Math.floor(tick.month / 3) + 1,
                    })}
              </text>
            </g>
          ))}

          {/* The pointed-at quarter and its report */}
          {active && (
            <>
              <rect
                x={Math.max(LEFT, x(dayMs(active.quarter.previousEnd)))}
                y={FILL.top}
                width={Math.max(
                  1,
                  x(active.t) -
                    Math.max(LEFT, x(dayMs(active.quarter.previousEnd))),
                )}
                height={FILL.height}
                fill="var(--chart-1)"
                opacity={0.1}
              />
              {active.dayZero != null && active.dayZero <= x.domain[1] && (
                <line
                  x1={x(active.dayZero)}
                  x2={x(active.dayZero)}
                  y1={FILL.top}
                  y2={PRICE.top + PRICE.height}
                  stroke="var(--chart-2)"
                  strokeDasharray="3 3"
                />
              )}
            </>
          )}

          {/* Fill */}
          <text x={LEFT} y={11} className="fill-foreground font-medium">
            {t(`chain.panel.${metric}`)}
          </text>
          {(filled ? view.fill.ticks : []).map((tick) => (
            <YTick
              key={tick}
              y={yFill(tick)}
              left={LEFT}
              right={right}
              label={fillTick(tick)}
              strong={metric === "change" && tick === 0}
            />
          ))}
          {!filled && (
            <text
              x={(LEFT + right) / 2}
              y={FILL.top + FILL.height / 2}
              textAnchor="middle"
              className="fill-muted-foreground"
            >
              {noFill}
            </text>
          )}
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
                  y1={FILL.top + FILL.height - 7}
                  y2={FILL.top + FILL.height}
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

          {/* Share price */}
          <text
            x={LEFT}
            y={PRICE.top - 11}
            className="fill-foreground font-medium"
          >
            {t(
              prices?.adjusted === false
                ? "chain.panel.close"
                : "chain.panel.adjusted",
            )}
          </text>
          {closes.length > 0 ? (
            <>
              {view.price.ticks.map((tick) => (
                <YTick
                  key={tick}
                  y={yPrice(tick)}
                  left={LEFT}
                  right={right}
                  label={num(tick, view.price.digits)}
                />
              ))}
              <path
                d={linePath(
                  closes.map(([at, close]) => [x(at), yPrice(close)]),
                )}
                fill="none"
                stroke="var(--chart-2)"
                strokeWidth={1.75}
                strokeLinejoin="round"
              />
              {points.map((point, index) => {
                if (point.dayZero == null || point.dayZero < x.domain[0])
                  return null;
                const y = reportY(point.quarter.periodEnd);
                return (
                  <path
                    key={point.t}
                    d={`M${x(point.dayZero)} ${y - 5}l4.5 -8h-9z`}
                    fill="var(--chart-2)"
                    stroke="var(--card)"
                    strokeWidth={1}
                    opacity={
                      cursor.active == null || index === cursor.active ? 1 : 0.4
                    }
                  />
                );
              })}
            </>
          ) : (
            <text
              x={(LEFT + right) / 2}
              y={PRICE.top + PRICE.height / 2}
              textAnchor="middle"
              className="fill-muted-foreground"
            >
              {t(
                prices?.withheldAfter
                  ? "chain.allWithheld"
                  : "chain.noPricesInPanel",
              )}
            </text>
          )}
          {withheldFrom != null && withheldFrom < right && (
            <g data-testid="withheld-region">
              <rect
                x={withheldFrom}
                y={PRICE.top}
                width={right - withheldFrom}
                height={PRICE.height}
                fill="var(--muted-foreground)"
                opacity={0.12}
              />
              {right - withheldFrom > 90 && (
                <text
                  x={(withheldFrom + right) / 2}
                  y={PRICE.top + PRICE.height / 2}
                  textAnchor="middle"
                  className="fill-muted-foreground"
                >
                  {t("chain.withheld")}
                </text>
              )}
            </g>
          )}
        </svg>
      </div>
      {active && (
        <ChartTooltip
          x={x(active.t)}
          top={FILL.top}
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
