import { useTranslation } from "react-i18next";
import type { FillMeasure, ReturnMeasure } from "@shared/types";
import { QuarterMark } from "@renderer/components/charts/marks";
import { measureText, returnText } from "@renderer/lib/analysisText";
import { signedPercent } from "@renderer/lib/format";
import type { ShownMetric } from "@renderer/lib/analysisView";
import { confirmedMoves, type QuarterPrices } from "@renderer/lib/priceJumps";

/** A fill or its change in a table; a thin one carries the charts' ring. */
export function MeasureValue({
  measure,
  metric,
  showThin,
}: Readonly<{
  measure: FillMeasure;
  metric: ShownMetric;
  showThin: boolean;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const text = measureText(t, measure, metric, showThin);
  if (!showThin || !measure.thin || measure.value != null) return <>{text}</>;
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <svg
        width="12"
        height="12"
        className="shrink-0"
        aria-hidden
        data-testid="thin-mark"
      >
        <QuarterMark x={6} y={6} size={4} thin />
      </svg>
      <span className="whitespace-nowrap">{text}</span>
      <span className="sr-only">{t("table.thinMark")}</span>
    </span>
  );
}

/**
 * A share move as its column names it, and the share's own under it. One
 * that rests on a large move the user confirmed says so.
 */
export function ReturnValue({
  measure,
  prices,
}: Readonly<{
  measure: ReturnMeasure;
  prices: QuarterPrices;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      {returnText(t, measure)}
      {measure.marketAdjusted && measure.own != null && (
        <span className="block text-xs font-normal whitespace-nowrap text-muted-foreground">
          {t("analysis.ownReturn", { value: signedPercent(measure.own) })}
        </span>
      )}
      {confirmedMoves(measure, prices).length > 0 && (
        <span className="block text-xs font-normal text-muted-foreground">
          {t("jumps.byYou")}
        </span>
      )}
    </>
  );
}
