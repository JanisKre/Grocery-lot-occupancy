import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { ChainQuarter, ReturnWindow } from "@shared/types";
import {
  points as formatPoints,
  signed,
  signedPercent,
} from "@renderer/lib/format";
import { reactionPoints } from "@renderer/lib/analysisView";
import {
  measureCount,
  quarterLabel,
  returnLabel,
} from "@renderer/lib/analysisText";
import {
  confirmedMoves,
  moveText,
  type QuarterPrices,
} from "@renderer/lib/priceJumps";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { ChartTooltip } from "./ChartTooltip";
import { QuarterMark, YTick } from "./marks";
import { linearScale, niceAxis } from "./scale";
import { usePointCursor } from "./use-point-cursor";
import { useWidth } from "./use-width";

const LEFT = 52;
const RIGHT = 16;
const TOP = 12;
const PLOT = 300;
const HEIGHT = TOP + PLOT + 44;
/** Distance within which the pointer takes hold of a dot. */
const REACH_PX = 24;

/**
 * Change in fill against the return around the report, one dot per
 * chain-quarter, with the two zero lines. No line is fitted through the
 * dots: the verdict beside the chart says what they support, and no more.
 */
export function ReactionScatter({
  quarters,
  window: returnWindow,
  showThin,
  highlight,
  names,
  pricesOf,
  onOpenQuarter,
}: Readonly<{
  quarters: readonly ChainQuarter[];
  window: ReturnWindow;
  showThin: boolean;
  /** With several chains: the one in colour; the others stay as context. */
  highlight?: string | null;
  /** Ticker → chain name for the tooltip. */
  names: ReadonlyMap<string, string>;
  pricesOf: (ticker: string) => QuarterPrices;
  onOpenQuarter: (ticker: string, periodEnd: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [ref, width] = useWidth<HTMLDivElement>();
  const right = width - RIGHT;
  const dots = useMemo(
    () =>
      reactionPoints(quarters, showThin).sort(
        (a, b) =>
          Number(a.quarter.ticker === highlight) -
            Number(b.quarter.ticker === highlight) || a.x - b.x,
      ),
    [quarters, showThin, highlight],
  );
  const adjusted = dots[0]?.quarter.return.marketAdjusted ?? true;
  const xAxis = niceAxis(
    dots.map((d) => d.x),
    { symmetric: true, count: width < 480 ? 4 : 8 },
  );
  const yAxis = niceAxis(
    dots.map((d) => d.y),
    { symmetric: true, count: 6 },
  );
  const x = linearScale(xAxis.domain, [LEFT, right]);
  const y = linearScale(yAxis.domain, [TOP + PLOT, TOP]);
  const open = (index: number): void =>
    onOpenQuarter(dots[index].quarter.ticker, dots[index].quarter.periodEnd);
  const nameOf = (ticker: string): string => names.get(ticker) ?? ticker;
  const cursor = usePointCursor({
    count: dots.length,
    label: t("scatter.label"),
    valueText: (index) => {
      const { quarter } = dots[index];
      return [
        nameOf(quarter.ticker),
        quarterLabel(t, quarter),
        `${t("analysis.metric.change")}: ${formatPoints(dots[index].x)}`,
        `${returnLabel(t, returnWindow, quarter.return.marketAdjusted)}: ${signedPercent(dots[index].y)}`,
      ].join(". ");
    },
    onOpen: open,
  });
  const active = cursor.active == null ? null : dots[cursor.active];

  if (dots.length === 0)
    return (
      <div ref={ref}>
        <EmptyState
          compact
          title={t("scatter.empty")}
          description={t("scatter.emptyText")}
        />
      </div>
    );

  return (
    <div ref={ref} className="relative">
      <div
        {...cursor.props}
        className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const at = [event.clientX - box.left, event.clientY - box.top];
          let best: number | null = null;
          let reach = REACH_PX;
          dots.forEach((dot, index) => {
            const d = Math.hypot(x(dot.x) - at[0], y(dot.y) - at[1]);
            if (d < reach) [best, reach] = [index, d];
          });
          cursor.setActive(best);
        }}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <svg
          width={width}
          height={HEIGHT}
          className="block text-xs"
          aria-hidden
          data-testid="scatter"
        >
          {yAxis.ticks.map((tick) => (
            <YTick
              key={tick}
              y={y(tick)}
              left={LEFT}
              right={right}
              label={signedPercent(tick, yAxis.digits)}
              strong={tick === 0}
            />
          ))}
          {xAxis.ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={x(tick)}
                x2={x(tick)}
                y1={TOP}
                y2={TOP + PLOT}
                stroke="var(--foreground)"
                strokeOpacity={tick === 0 ? 0.45 : 0.06}
              />
              <text
                x={x(tick)}
                y={TOP + PLOT + 16}
                textAnchor="middle"
                className="fill-muted-foreground tabular"
              >
                {signed(tick, xAxis.digits)}
              </text>
            </g>
          ))}
          <text
            x={(LEFT + right) / 2}
            y={HEIGHT - 6}
            textAnchor="middle"
            className="fill-foreground"
          >
            {t("scatter.xAxis")}
          </text>
          {dots.map((dot, index) => (
            <QuarterMark
              key={`${dot.quarter.ticker} ${dot.quarter.periodEnd}`}
              x={x(dot.x)}
              y={y(dot.y)}
              thin={dot.thin}
              heldOut={dot.heldOut}
              active={index === cursor.active}
              muted={highlight != null && dot.quarter.ticker !== highlight}
            />
          ))}
        </svg>
      </div>
      {active && (
        <ChartTooltip
          x={x(active.x)}
          top={Math.min(Math.max(8, y(active.y) - 40), PLOT - 110)}
          width={width}
          title={`${nameOf(active.quarter.ticker)} · ${quarterLabel(t, active.quarter)}`}
          rows={[
            {
              label: t("analysis.metric.change"),
              value: formatPoints(active.x),
            },
            {
              label: t("analysis.pairsCompared"),
              value: measureCount(t, active.quarter.change),
            },
            {
              label: returnLabel(t, returnWindow, adjusted),
              value: signedPercent(active.y),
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
            ...confirmedMoves(
              active.quarter.return,
              pricesOf(active.quarter.ticker),
            ).map((move) => ({
              label: t("jumps.byYou"),
              value: moveText(move),
            })),
          ]}
          hint={t(
            active.heldOut ? "analysis.heldOutQuarter" : "chain.openHint",
          )}
        />
      )}
    </div>
  );
}
