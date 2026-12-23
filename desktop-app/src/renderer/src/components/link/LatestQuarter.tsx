import { useTranslation } from "react-i18next";
import type { ChainAnalysis, ReturnWindow } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { leftOutText, returnText } from "@renderer/lib/analysisText";
import { latestShown, usualFill } from "@renderer/lib/analysisView";
import {
  isoDate,
  num,
  percent,
  signedPercent,
  size,
} from "@renderer/lib/format";
import type { ChainCounts } from "@renderer/lib/useChainCounts";

/** Below this a difference shows as 0.0. */
const FLAT = 0.05;

function Fact({
  title,
  figure,
  note,
}: Readonly<{
  title: string;
  figure: string;
  note: string;
}>): React.JSX.Element {
  return (
    <div className="space-y-0.5">
      <dt className="text-sm text-muted-foreground">{title}</dt>
      <dd>
        <p className="tabular text-xl font-semibold">{figure}</p>
        <p className="text-xs text-muted-foreground">{note}</p>
      </dd>
    </div>
  );
}

/**
 * What the answer is made of, in the newest quarter that has both: the lots
 * against a year ago and the share against the market. One quarter is not
 * the answer, so it says which one it is and whether the answer uses it.
 */
export function LatestQuarter({
  analysis,
  window: returnWindow,
  counts,
  onOpenQuarter,
}: Readonly<{
  analysis: ChainAnalysis;
  window: ReturnWindow;
  counts: ChainCounts;
  onOpenQuarter: (periodEnd: string) => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const latest = latestShown(analysis.quarters);
  const change = latest?.change.value;
  if (!latest || change == null) return null;
  const { own, value, marketAdjusted } = latest.return;
  const against = value ?? 0;
  const reason = leftOutText(t, latest, "chain");
  const usual = usualFill(analysis.images);
  return (
    <section
      aria-label={t("latest.title", { date: isoDate(latest.periodEnd) })}
      className="space-y-3"
      data-testid="latest"
    >
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-sm font-semibold">
          {t("latest.title", { date: isoDate(latest.periodEnd) })}
        </h3>
        <Button
          variant="link"
          size="inline"
          className="text-xs"
          onClick={() => onOpenQuarter(latest.periodEnd)}
        >
          {t("latest.open")}
        </Button>
        {reason && (
          <p className="text-xs text-muted-foreground">
            {t("latest.notUsed", { reason })}
          </p>
        )}
      </div>
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <Fact
          title={t("latest.lots")}
          figure={t(
            change > FLAT
              ? "latest.fuller"
              : change < -FLAT
                ? "latest.emptier"
                : "latest.same",
            { value: size(change) },
          )}
          note={t("latest.point", { stores: num(latest.change.n) })}
        />
        <Fact
          title={t(`latest.share.${returnWindow}`)}
          figure={
            own == null || value == null
              ? t("tile.share.noMove")
              : !marketAdjusted
                ? signedPercent(own)
                : t(
                    against > FLAT
                      ? "latest.ahead"
                      : against < -FLAT
                        ? "latest.behind"
                        : "latest.level",
                    { value: size(against) },
                  )
          }
          note={
            own == null || value == null
              ? returnText(t, latest.return)
              : marketAdjusted
                ? t("latest.moves", {
                    share: signedPercent(own),
                    market: signedPercent(own - value),
                  })
                : t("tile.share.alone")
          }
        />
      </dl>
      <p className="tabular text-xs text-muted-foreground">
        {t("latest.basis", {
          cars: num(counts.vehicles),
          images: num(counts.counted),
          stores: num(counts.pictured),
        })}{" "}
        {usual != null && t("latest.usual", { usual: percent(usual) })}
      </p>
    </section>
  );
}
