import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { lotUnanswered } from "@shared/analysis/admissibility";
import type { ChainRow, PriceSeriesInfo, ReturnWindow } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { isoDate, MISSING, num, points } from "@renderer/lib/format";
import { cn } from "@renderer/lib/utils";
import { sortChains, type ScreenerSort } from "@renderer/lib/analysisView";
import {
  measureCount,
  returnLabel,
  returnText,
  verdictLabel,
  whenKnown,
} from "@renderer/lib/analysisText";
import { jumpsToCheck } from "@renderer/lib/priceJumps";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { MeasureValue, ReturnValue } from "./MeasureValue";
import { chainLimits } from "@renderer/components/link/useNextSteps";

/** A dash with the reason under it: missing is never empty and never zero. */
function Missing({ reason }: Readonly<{ reason: string }>): React.JSX.Element {
  return (
    <>
      <span aria-hidden>{MISSING}</span>
      <span className="block text-xs font-normal text-muted-foreground">
        {reason}
      </span>
    </>
  );
}

/** How far the chain is, and what keeps quarters or stores out of it. */
function RowStatus({
  row,
  market,
}: Readonly<{
  row: ChainRow;
  market: PriceSeriesInfo | null;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { set, openStore } = useViewStore();
  const stores = useWatchlistStore((s) => s.active?.stores) ?? [];
  const [limit] = chainLimits(row);
  const counted = row.stores.counted > 0;
  const jumps = jumpsToCheck(row, market);
  const link = (label: string, run: () => void): React.JSX.Element => (
    <Button
      variant="link"
      size="inline"
      className="block text-left text-xs whitespace-normal"
      onClick={run}
    >
      {label}
    </Button>
  );
  const own = stores.filter((s) =>
    row.ticker ? s.ticker === row.ticker : !s.ticker && s.chain === row.chain,
  );
  const unanswered = own.find(lotUnanswered);
  const status =
    limit === "no-ticker" && counted
      ? "limit.noTickerCounted"
      : limit === "no-fiscal-calendar" && counted
        ? "limit.calendarCounted"
        : limit && `limit.${limit}`;
  return (
    <>
      {status ? t(status) : verdictLabel(t, row.estimate)}
      {limit === "no-ticker" &&
        own.length > 0 &&
        link(t("next.no-ticker"), () => openStore(own[0].id, "sources"))}
      {row.jumpQuarters > 0 &&
        jumps &&
        link(
          t("jumps.quarters", {
            count: row.jumpQuarters,
            formatted: num(row.jumpQuarters),
          }),
          () => set({ priceJumps: { symbol: jumps.symbol, role: jumps.role } }),
        )}
      {row.stores.lotUnanswered > 0 &&
        unanswered &&
        link(
          t("lot.unanswered", {
            count: row.stores.lotUnanswered,
            formatted: num(row.stores.lotUnanswered),
          }),
          () => openStore(unanswered.id, "lot"),
        )}
    </>
  );
}

/**
 * Every chain with its newest quarter; a click on the row opens it. Starts
 * with quarters still to be reported, then the latest report; the
 * coefficient is no column and no order, so chains are not ranked by it.
 */
export function ScreenerTable({
  rows,
  window,
  showThin,
  market,
  onPick,
  onOpenQuarter,
}: Readonly<{
  rows: readonly ChainRow[];
  window: ReturnWindow;
  showThin: boolean;
  market: PriceSeriesInfo | null;
  onPick: (ticker: string) => void;
  onOpenQuarter: (ticker: string, periodEnd: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [sort, setSort] = useState<ScreenerSort>("report");
  const [descending, setDescending] = useState(true);
  const sorted = useMemo(
    () => sortChains(rows, sort, descending),
    [rows, sort, descending],
  );
  const adjusted =
    rows.find((r) => r.latest)?.latest?.return.marketAdjusted ?? true;

  const header = (
    column: ScreenerSort,
    label: string,
    right = false,
  ): React.JSX.Element => {
    const on = sort === column;
    const Arrow = descending ? ArrowDown : ArrowUp;
    return (
      <TableHead
        className={right ? "text-right" : undefined}
        aria-sort={on ? (descending ? "descending" : "ascending") : "none"}
      >
        <Button
          variant="ghost"
          size="xs"
          className={cn(
            "h-auto min-h-7 whitespace-normal",
            right ? "-mr-2.5 text-right" : "-ml-2.5 text-left",
          )}
          onClick={() => {
            const text = column === "ticker" || column === "chain";
            setDescending(on ? !descending : !text);
            setSort(column);
          }}
        >
          {label}
          {on && <Arrow />}
        </Button>
      </TableHead>
    );
  };

  return (
    <Table className="tabular" data-testid="screener">
      <TableHeader>
        <TableRow>
          {header("ticker", t("table.ticker"))}
          {header("chain", t("table.chain"))}
          {header("report", t("table.quarterAndReport"))}
          {header("change", t("analysis.metric.change"), true)}
          {header("gap", t("table.segmentGap"), true)}
          {header(
            "pairs",
            t("table.pairsKnown", { when: whenKnown(t, window) }),
            true,
          )}
          {header("return", returnLabel(t, window, adjusted), true)}
          {header("quarters", t("table.quarters"), true)}
          <TableHead className="text-xs">{t("table.status")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((row) => {
          const { latest, ticker } = row;
          return (
            <TableRow
              key={`${row.ticker} ${row.chain}`}
              className={latest && ticker ? "cursor-pointer" : undefined}
              // For the mouse; the date in the row is the button for keys.
              onClick={(event) => {
                if (!latest || !ticker) return;
                if ((event.target as Element).closest("button")) return;
                onOpenQuarter(ticker, latest.periodEnd);
              }}
            >
              <TableCell className="font-medium">
                {ticker ? (
                  <Button
                    variant="link"
                    size="inline"
                    onClick={() => onPick(ticker)}
                  >
                    {ticker}
                  </Button>
                ) : (
                  MISSING
                )}
              </TableCell>
              <TableCell className="min-w-28">
                {row.chain}
                <span className="block text-xs text-muted-foreground">
                  {[
                    row.segment && t(`segment.${row.segment}`),
                    row.delistedIn &&
                      t("table.delisted", { year: row.delistedIn }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </TableCell>
              <TableCell className="min-w-36">
                {latest && ticker ? (
                  <>
                    <Button
                      variant="link"
                      size="inline"
                      onClick={() => onOpenQuarter(ticker, latest.periodEnd)}
                    >
                      {isoDate(latest.periodEnd)}
                    </Button>
                    <span className="block text-xs text-muted-foreground">
                      {latest.announcement
                        ? t("table.reported", {
                            date: isoDate(latest.announcement.easternDate),
                          })
                        : t(
                            `analysis.announcement.${latest.announcementStatus}`,
                          )}
                    </span>
                  </>
                ) : (
                  <Missing reason={t("table.noImages")} />
                )}
              </TableCell>
              <TableCell className="min-w-28 text-right">
                {latest &&
                (latest.change.value != null ||
                  (showThin && latest.change.thin)) ? (
                  <MeasureValue
                    measure={latest.change}
                    metric="change"
                    showThin={showThin}
                  />
                ) : (
                  <Missing
                    reason={
                      latest
                        ? measureCount(t, latest.change)
                        : t("table.noImages")
                    }
                  />
                )}
              </TableCell>
              <TableCell className="text-right">
                {latest?.segmentGap != null ? (
                  points(latest.segmentGap)
                ) : (
                  <Missing reason={t("table.fewChainsInSegment")} />
                )}
              </TableCell>
              <TableCell className="text-right">
                {latest
                  ? `${num(latest.pairs.all)} / ${num(latest.pairs.known)}`
                  : MISSING}
              </TableCell>
              <TableCell className="text-right">
                {latest?.return.value != null ? (
                  <ReturnValue
                    measure={latest.return}
                    prices={{ chain: row.prices, market }}
                  />
                ) : (
                  <Missing
                    reason={
                      latest
                        ? returnText(t, latest.return)
                        : t("table.noImages")
                    }
                  />
                )}
              </TableCell>
              <TableCell className="text-right">{num(row.quarters)}</TableCell>
              <TableCell className="min-w-28 text-xs">
                <RowStatus row={row} market={market} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
