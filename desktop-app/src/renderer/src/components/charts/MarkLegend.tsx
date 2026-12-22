import { useTranslation } from "react-i18next";
import type { FillMetric } from "@renderer/lib/analysisView";
import { LegendItem } from "./ChartFrame";
import { QuarterMark } from "./marks";

/** The legend of the quarter marks, for a time series also error bar and gap. */
export function MarkLegend({
  metric,
  thin,
  heldOut,
  series = false,
}: Readonly<{
  /** A change rests on pairs of the same store, a level on stores. */
  metric: FillMetric;
  thin: boolean;
  heldOut: boolean;
  series?: boolean;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const basis = metric === "change" ? "pairs" : "stores";
  return (
    <>
      <LegendItem label={t(`legend.enough.${basis}`)}>
        <QuarterMark x={8} y={6} />
      </LegendItem>
      {thin && (
        <LegendItem label={t(`legend.thin.${basis}`)}>
          <QuarterMark x={8} y={6} thin />
        </LegendItem>
      )}
      {heldOut && (
        <LegendItem label={t("legend.heldOut")}>
          <QuarterMark x={8} y={6} heldOut />
        </LegendItem>
      )}
      {series && (
        <>
          <LegendItem label={t("legend.error")}>
            <path
              d="M5 1h6m-3 0V11m-3 0h6"
              stroke="var(--chart-1)"
              strokeWidth={1.25}
              fill="none"
            />
          </LegendItem>
          <LegendItem label={t("legend.gap")}>
            <path d="M8 3v7" stroke="var(--muted-foreground)" strokeWidth={2} />
          </LegendItem>
        </>
      )}
    </>
  );
}
