import { useTranslation } from "react-i18next";
import type { ChainQuarter, ReturnWindow } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { isoDate, num, points } from "@renderer/lib/format";
import {
  leftOutText,
  measureCount,
  reportText,
  returnLabel,
  whenKnown,
} from "@renderer/lib/analysisText";
import type { QuarterPrices } from "@renderer/lib/priceJumps";
import { MeasureValue, ReturnValue } from "./MeasureValue";

/** Held out, or the reason why the quarter is not part of the result. */
function NotUsed({
  quarter,
  scope,
}: Readonly<{
  quarter: ChainQuarter;
  scope: "chain" | "pooled";
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const reason = leftOutText(t, quarter, scope);
  if (!quarter.heldOut && !reason) return null;
  return (
    <span className="block text-xs text-muted-foreground">
      {quarter.heldOut ? t("heldOut.badge") : t("table.notUsed", { reason })}
    </span>
  );
}

/** Every quarter of a chain as text, newest first: the charts as a table. */
export function QuarterTable({
  quarters,
  window,
  showThin,
  names,
  pricesOf,
  onOpen,
}: Readonly<{
  quarters: readonly ChainQuarter[];
  window: ReturnWindow;
  showThin: boolean;
  /** Set when the table holds several chains. */
  names?: ReadonlyMap<string, string>;
  pricesOf: (ticker: string) => QuarterPrices;
  onOpen: (ticker: string, periodEnd: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const scope = names ? "pooled" : "chain";
  const adjusted = quarters[0]?.return.marketAdjusted ?? true;
  return (
    <Table className="tabular">
      <TableHeader>
        <TableRow>
          {names && (
            <TableHead className="text-xs">{t("table.chain")}</TableHead>
          )}
          <TableHead className="text-xs">{t("table.quarterEnd")}</TableHead>
          <TableHead className="text-right text-xs">
            {t("analysis.metric.level")}
          </TableHead>
          <TableHead className="text-right text-xs">
            {t("analysis.metric.change")}
          </TableHead>
          <TableHead className="text-right text-xs">
            {t("table.segmentGap")}
          </TableHead>
          <TableHead className="text-right text-xs">
            {t("table.pairs")}
          </TableHead>
          <TableHead className="text-xs">{t("table.report")}</TableHead>
          <TableHead className="text-right text-xs">
            {returnLabel(t, window, adjusted)}
          </TableHead>
          {window !== "quarter" && (
            <TableHead className="text-right text-xs">
              {returnLabel(t, "quarter", adjusted)}
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...quarters].reverse().map((q) => (
          <TableRow
            key={`${q.ticker} ${q.periodEnd}`}
            className="cursor-pointer"
            // For the mouse; the date in the row is the button for keys.
            onClick={(event) => {
              if ((event.target as Element).closest("button")) return;
              onOpen(q.ticker, q.periodEnd);
            }}
          >
            {names && <TableCell>{names.get(q.ticker) ?? q.ticker}</TableCell>}
            <TableCell className="min-w-32 whitespace-normal">
              <Button
                variant="link"
                size="inline"
                onClick={() => onOpen(q.ticker, q.periodEnd)}
              >
                {isoDate(q.periodEnd)}
              </Button>
              <NotUsed quarter={q} scope={scope} />
            </TableCell>
            <TableCell className="text-right whitespace-nowrap">
              <MeasureValue
                measure={q.level}
                metric="level"
                showThin={showThin}
              />
            </TableCell>
            <TableCell className="text-right whitespace-nowrap">
              <MeasureValue
                measure={q.change}
                metric="change"
                showThin={showThin}
              />
            </TableCell>
            <TableCell className="text-right">{points(q.segmentGap)}</TableCell>
            <TableCell className="min-w-24 text-right">
              {q.change.status === "ok"
                ? num(q.change.n)
                : measureCount(t, q.change)}
              <span className="block text-xs text-muted-foreground">
                {t("table.knownPairs", {
                  n: num(q.pairs.known),
                  when: whenKnown(t, window),
                })}
              </span>
            </TableCell>
            <TableCell className="min-w-40">
              {q.announcementStatus === "pick" && !q.announcement ? (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => onOpen(q.ticker, q.periodEnd)}
                >
                  {t("quarter.pickReport")}
                </Button>
              ) : (
                <>
                  {reportText(t, q)}
                  {q.announcement && (
                    <span className="block text-xs text-muted-foreground">
                      {t("quarter.dayZero", {
                        date: isoDate(q.announcement.dayZero),
                      })}
                    </span>
                  )}
                </>
              )}
            </TableCell>
            <TableCell className="min-w-28 text-right">
              <ReturnValue measure={q.return} prices={pricesOf(q.ticker)} />
              {q.return.nextReportInside && (
                <span className="block text-xs text-muted-foreground">
                  {t("table.nextReportInside")}
                </span>
              )}
            </TableCell>
            {window !== "quarter" && (
              <TableCell className="min-w-28 text-right">
                <ReturnValue
                  measure={q.quarterReturn}
                  prices={pricesOf(q.ticker)}
                />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
