import { useTranslation } from "react-i18next";
import type {
  ChainQuarter,
  Estimate,
  EstimateLimit,
  Provenance,
  ReturnWindow,
} from "@shared/types";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { num, signed } from "@renderer/lib/format";
import { latestLines, verdictText } from "@renderer/lib/analysisText";

/** The coefficient, never without its interval and the number of quarters. */
function Figures({
  estimate,
  scope,
}: Readonly<{
  estimate: Estimate;
  scope: "chain" | "pooled";
}>): React.JSX.Element {
  const { t } = useTranslation();
  const facts: Array<[string, string, string?]> = [
    ["r", signed(estimate.r, 2)],
    [
      t("verdict.interval"),
      t("verdict.range", {
        low: signed(estimate.low, 2),
        high: signed(estimate.high, 2),
      }),
      t(`verdict.assumption.${scope}`),
    ],
    ...(scope === "chain"
      ? ([[t("verdict.rho"), signed(estimate.rho, 2)]] as [string, string][])
      : []),
  ];
  return (
    <dl className="tabular flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs">
      <div>
        <dt className="sr-only">{t("table.quarters")}</dt>
        <dd className="font-medium">
          {[
            t("verdict.n", { count: estimate.n, formatted: num(estimate.n) }),
            ...(scope === "pooled"
              ? [t("verdict.nChains", { n: num(estimate.chains) })]
              : []),
          ].join(", ")}
        </dd>
      </div>
      {facts.map(([label, value, note]) => (
        <div key={label} className="flex gap-1.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">
            {value}
            {note && (
              <span className="font-normal text-muted-foreground">
                {" "}
                ({note})
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The answer first, in words; the figures it rests on under it. The verdict
 * comes from the main process and depends on the interval and the minimum
 * numbers alone. The first line says what this view is not, and stays.
 */
export function VerdictPanel({
  estimate,
  scope,
  window,
  provenance,
  known,
  latest,
  latestIsNewest = true,
  onOpenLatest,
  limit,
  ticker = "",
  next,
}: Readonly<{
  estimate: Estimate;
  scope: "chain" | "pooled";
  window: ReturnWindow;
  provenance: Provenance;
  /** Quarters of the result whose figures were known before the report. */
  known: number;
  /** The newest quarter with a change in fill (one chain only). */
  latest?: ChainQuarter | null;
  /** False: quarters after it have too few comparisons. */
  latestIsNewest?: boolean;
  onOpenLatest?: () => void;
  /** What the chain needs first. */
  limit?: EstimateLimit;
  ticker?: string;
  /** The buttons that lead on, under the verdict. */
  next?: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { knowledge } = provenance;
  const [move, basis] = latest
    ? latestLines(t, latest, window, { newest: latestIsNewest, scope })
    : [];
  return (
    <section
      aria-label={t("verdict.title")}
      className="overflow-hidden rounded-lg border bg-card"
    >
      <div className="flex items-center gap-3 border-b border-warning/40 bg-warning/10 px-4 py-1 text-xs">
        <p role="note" data-testid="exploratory" className="min-w-0 flex-1">
          <span className="font-semibold">{t("exploratory.title")}</span>{" "}
          {t(
            provenance.specification.frozen
              ? "exploratory.frozen"
              : "exploratory.notFrozen",
          )}{" "}
          {t("exploratory.backwards")}
        </p>
        {knowledge === "hindsight" && (
          <Badge variant="warning" data-testid="hindsight-badge">
            {t("controls.hindsightBadge")}
          </Badge>
        )}
      </div>
      <div className="space-y-1.5 px-4 py-2.5">
        <p
          className="text-base leading-snug font-semibold"
          data-testid="verdict"
        >
          {verdictText(t, estimate, {
            scope,
            knowledge: knowledge ?? "hindsight",
            known,
            limit,
            ticker,
          })}
        </p>
        {next}
        {move && (
          <p className="text-sm leading-snug" data-testid="latest">
            {move}
            <span className="block text-muted-foreground">
              {basis}{" "}
              <Button variant="link" size="inline" onClick={onOpenLatest}>
                {t("latest.open")}
              </Button>
            </span>
          </p>
        )}
        {scope === "pooled" && (
          <p className="text-sm leading-snug">
            {t("verdict.withinQuarter")} {t("verdict.byChance")}
          </p>
        )}
        {estimate.r != null && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
            <Figures estimate={estimate} scope={scope} />
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              {t("verdict.caveat")}
              <InfoButton label={t("verdict.title")} align="end">
                <p>{t("verdict.infoR")}</p>
                <p>{t("verdict.infoInterval")}</p>
                {scope === "chain" && <p>{t("verdict.infoRho")}</p>}
                <p>
                  {t(
                    estimate.marketAdjusted
                      ? "verdict.infoAdjusted"
                      : "verdict.infoNotAdjusted",
                  )}
                </p>
                <p>{t("verdict.infoImages")}</p>
              </InfoButton>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
