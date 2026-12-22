import { useTranslation } from "react-i18next";
import type { PriceLine } from "@shared/types";
import { dayMs } from "@renderer/lib/analysisView";
import { num } from "@renderer/lib/format";
import { YTick } from "./marks";
import {
  linePath,
  niceAxis,
  timeTicks,
  linearScale,
  type Scale,
} from "./scale";

/**
 * What the charts of one chain share: the time axis and, on it, the share
 * price with its reports. Each measure has a panel and a scale of its own.
 */
export const LEFT = 52;
export const RIGHT = 16;
/** Above a panel: room for its name and unit. */
const HEAD = 20;
const FILL_HEIGHT = 136;
const PRICE_HEIGHT = 128;
/** Without prices the upper panel stands alone and gets more room. */
const ALONE_HEIGHT = 190;
const GAP = 30;
const AXIS = 24;

export interface Panel {
  top: number;
  bottom: number;
}

/** Where the panels stand; one without data is not drawn at all. */
export function panelLayout(
  hasFill: boolean,
  hasPrice: boolean,
): { fill: Panel | null; price: Panel | null; bottom: number; height: number } {
  const fill = hasFill
    ? { top: HEAD, bottom: HEAD + (hasPrice ? FILL_HEIGHT : ALONE_HEIGHT) }
    : null;
  const top = fill ? fill.bottom + GAP : HEAD;
  const price = hasPrice ? { top, bottom: top + PRICE_HEIGHT } : null;
  const bottom = (price ?? fill)?.bottom ?? HEAD;
  return { fill, price, bottom, height: bottom + AXIS };
}

/** Years or quarters as lines through all panels, named once below them. */
export function TimeGrid({
  x,
  right,
  bottom,
}: Readonly<{ x: Scale; right: number; bottom: number }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      {timeTicks(x.domain as [number, number], right - LEFT).map((tick) => (
        <g key={tick.t}>
          <line
            x1={x(tick.t)}
            x2={x(tick.t)}
            y1={HEAD}
            y2={bottom}
            stroke="var(--foreground)"
            strokeOpacity={tick.month === 1 ? 0.12 : 0.05}
          />
          <text
            x={x(tick.t)}
            y={bottom + AXIS - 8}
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
    </>
  );
}

/** A report on the time axis: the quarter it is on and its first trading day. */
export interface ReportMark {
  periodEnd: string;
  dayZero: number;
}

/** The closes, a triangle at each report, and what is held out. */
export function PricePanel({
  panel,
  prices,
  reports,
  active,
  x,
  right,
}: Readonly<{
  panel: Panel;
  prices: PriceLine;
  reports: readonly ReportMark[];
  /** The quarter pointed at; the other reports step back. */
  active?: string | null;
  x: Scale;
  right: number;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const closes = prices.points.flatMap(([day, close]) => {
    const at = dayMs(day);
    return at >= x.domain[0] ? [[at, close] as const] : [];
  });
  const axis = niceAxis(
    closes.map(([, close]) => close),
    { count: 4 },
  );
  const y = linearScale(axis.domain, [panel.bottom, panel.top]);
  const middle = (panel.top + panel.bottom) / 2;
  const withheldFrom = prices.withheldAfter
    ? x(Math.max(x.domain[0], dayMs(prices.withheldAfter)))
    : null;
  return (
    <>
      <text x={LEFT} y={panel.top - 9} className="fill-foreground font-medium">
        {t(prices.adjusted ? "chain.panel.adjusted" : "chain.panel.close")}
      </text>
      {closes.length > 0 ? (
        <>
          {axis.ticks.map((tick) => (
            <YTick
              key={tick}
              y={y(tick)}
              left={LEFT}
              right={right}
              label={num(tick, axis.digits)}
            />
          ))}
          <path
            d={linePath(closes.map(([at, close]) => [x(at), y(close)]))}
            fill="none"
            stroke="var(--chart-2)"
            strokeWidth={1.75}
            strokeLinejoin="round"
          />
          {reports.map(({ periodEnd, dayZero }) => {
            if (dayZero < x.domain[0]) return null;
            // Points at the close of its day, else at the time axis.
            const close = prices.reportCloses[periodEnd];
            const at = close == null ? panel.bottom : y(close);
            return (
              <path
                key={periodEnd}
                d={`M${x(dayZero)} ${at - 5}l4.5 -8h-9z`}
                fill="var(--chart-2)"
                stroke="var(--card)"
                strokeWidth={1}
                opacity={active == null || active === periodEnd ? 1 : 0.4}
              />
            );
          })}
        </>
      ) : (
        <text
          x={(LEFT + right) / 2}
          y={middle}
          textAnchor="middle"
          className="fill-muted-foreground"
        >
          {t("chain.allWithheld")}
        </text>
      )}
      {withheldFrom != null && withheldFrom < right && (
        <g data-testid="withheld-region">
          <rect
            x={withheldFrom}
            y={panel.top}
            width={right - withheldFrom}
            height={panel.bottom - panel.top}
            fill="var(--muted-foreground)"
            opacity={0.12}
          />
          {right - withheldFrom > 90 && closes.length > 0 && (
            <text
              x={(withheldFrom + right) / 2}
              y={middle}
              textAnchor="middle"
              className="fill-muted-foreground"
            >
              {t("chain.withheld")}
            </text>
          )}
        </g>
      )}
    </>
  );
}

const DAY = 86_400_000;

/** The time axis: from the first quarter, or the last `years`, to the end. */
export function timeScale(
  first: number,
  last: number,
  years: number | null,
  right: number,
): Scale {
  const start = Math.min(first, last - 365 * DAY);
  const from =
    years == null ? start : Math.max(start, last - years * 365.25 * DAY);
  return linearScale([from, last + 20 * DAY], [LEFT, right]);
}

/** Whether there is a price line to draw, be it all held out. */
export function hasPrices(prices: PriceLine | null): prices is PriceLine {
  return (
    prices != null && (prices.points.length > 0 || prices.withheldAfter != null)
  );
}
