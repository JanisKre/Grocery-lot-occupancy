import { useTranslation } from "react-i18next";
import type { Estimate, EstimateLimit, Provenance } from "@shared/types";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { Badge } from "@renderer/components/ui/badge";
import { num, signed } from "@renderer/lib/format";
import {
  verdictLabel,
  verdictText,
  type UnusedCounts,
} from "@renderer/lib/analysisText";

/** For the details: the coefficient, never without its interval and the number of quarters. */
export function Statistics({
  estimate,
  scope,
}: Readonly<{
  estimate: Estimate;
  scope: "chain" | "pooled";
}>): React.JSX.Element | null {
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
  if (estimate.r == null) return null;
  return (
    <section className="space-y-1">
      <h3 className="flex items-center gap-1 text-sm font-semibold">
        {t("link.statistics")}
        <InfoButton label={t("link.statistics")}>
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
      </h3>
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
    </section>
  );
}

/** How strong a link these quarters could show at all, and what it takes. */
export function Reach({
  estimate,
  scope,
}: Readonly<{
  estimate: Estimate;
  scope: "chain" | "pooled";
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const { power, n } = estimate;
  if (!power) return null;
  return (
    <section className="space-y-1" data-testid="reach">
      <h3 className="flex items-center gap-1 text-sm font-semibold">
        {t("reach.title")}
        <InfoButton label={t("reach.title")}>
          <p>{t("reach.info")}</p>
        </InfoButton>
      </h3>
      <p className="text-sm">
        {[
          power.detectable != null &&
            t("reach.detectable", {
              count: n,
              formatted: num(n),
              r: num(power.detectable, 2),
            }),
          t("reach.needed", {
            list: power.needed
              .map((step) =>
                t("reach.neededFor", { n: num(step.n), r: num(step.r, 1) }),
              )
              .join(", "),
          }),
          scope === "pooled" && t("reach.pooled"),
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
    </section>
  );
}

/**
 * The answer: in a few words, then in one sentence. The verdict comes from
 * the main process and depends on the interval and the minimum numbers
 * alone; the statistics behind it are in the details. The last line says
 * what this view is not, and stays.
 */
export function VerdictPanel({
  estimate,
  scope,
  provenance,
  known,
  limit,
  ticker = "",
  unused,
  children,
}: Readonly<{
  estimate: Estimate;
  scope: "chain" | "pooled";
  provenance: Provenance;
  /** Quarters of the result whose figures were known before the report. */
  known: number;
  /** What the chain needs first. */
  limit?: EstimateLimit;
  ticker?: string;
  /** There are counts, but none that may be used, and mostly why. */
  unused?: UnusedCounts;
  /** What is left out of the result, and the way to change that. */
  children?: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { knowledge } = provenance;
  return (
    <section
      aria-label={t("verdict.title")}
      className="overflow-hidden rounded-lg border border-primary/40 bg-card"
    >
      <div className="space-y-1.5 px-5 py-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {estimate.verdict !== "too-few" && (
            <h3 className="text-2xl font-semibold">
              {verdictLabel(t, estimate)}
            </h3>
          )}
          {knowledge === "hindsight" && estimate.r != null && (
            <Badge variant="warning" data-testid="hindsight-badge">
              {t("controls.hindsightBadge")}
            </Badge>
          )}
        </div>
        <p
          className={
            estimate.verdict === "too-few"
              ? "text-lg leading-snug font-semibold"
              : "text-base leading-snug"
          }
          data-testid="verdict"
        >
          {verdictText(t, estimate, {
            scope,
            knowledge: knowledge ?? "hindsight",
            known,
            limit,
            ticker,
            unused,
          })}
        </p>
        {scope === "pooled" && (
          <p className="text-sm leading-snug">
            {t("verdict.withinQuarter")} {t("verdict.byChance")}
          </p>
        )}
        {children}
      </div>
      <p
        role="note"
        data-testid="exploratory"
        className="border-t bg-muted/40 px-5 py-1.5 text-xs text-muted-foreground"
      >
        <span className="font-semibold">{t("exploratory.title")}</span>{" "}
        {t(
          provenance.specification.frozen
            ? "exploratory.frozen"
            : "exploratory.notFrozen",
        )}{" "}
        {t("exploratory.backwards")} {estimate.r != null && t("verdict.caveat")}
      </p>
    </section>
  );
}
