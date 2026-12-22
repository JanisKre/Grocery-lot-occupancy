import { useTranslation } from "react-i18next";
import type { PriceSeriesInfo, Provenance } from "@shared/types";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { Badge } from "@renderer/components/ui/badge";
import { imageTotals, mainExclusion } from "@renderer/lib/analysisView";
import { isoDate, num } from "@renderer/lib/format";

/** Limitations said in the badges or the bars already, not again in the list. */
const SHOWN_ELSEWHERE = new Set([
  "synthetic-example",
  "esri-pilot-only",
  "specification-not-frozen",
]);

/**
 * Where the figures of a view come from, always under them: image sources
 * and dates, detector, share prices, what was left out and what limits the
 * result. Badges name the two limits no figure may be read without.
 */
export function ProvenanceStrip({
  provenance,
  prices,
}: Readonly<{
  provenance: Provenance;
  /** Undefined: the view shows no returns. Null: none are imported. */
  prices?: PriceSeriesInfo | null;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const totals = imageTotals(provenance);
  const mainReason = mainExclusion(provenance);
  const limits = provenance.limitations.filter((l) => !SHOWN_ELSEWHERE.has(l));
  const excluded = Object.entries(provenance.excluded).filter(([, n]) => n);
  const facts: Array<[string, React.ReactNode]> = [
    [
      t("provenance.images"),
      totals.images === 0
        ? totals.excluded > 0
          ? t("provenance.noneUsed", { formatted: num(totals.excluded) })
          : t("provenance.noImages")
        : [
            t("provenance.imageCount", {
              count: totals.images,
              formatted: num(totals.images),
            }),
            provenance.sources
              .map((s) =>
                provenance.synthetic ? t("series.synthetic") : s.label,
              )
              .slice(0, 3)
              .join(", ") + (provenance.sources.length > 3 ? " …" : ""),
          ].join(" · "),
    ],
    [
      t("provenance.captured"),
      provenance.capturedFrom == null
        ? isoDate(null)
        : `${isoDate(provenance.capturedFrom)} – ${isoDate(provenance.capturedTo)}`,
    ],
    ...(provenance.publicationLagDays == null
      ? []
      : ([
          [
            t("provenance.lag"),
            t("provenance.lagDays", {
              days: num(Math.round(provenance.publicationLagDays)),
            }),
          ],
        ] as Array<[string, React.ReactNode]>)),
    [
      t("provenance.detector"),
      provenance.synthetic
        ? t("provenance.exampleDetector")
        : provenance.detector
          ? `${provenance.detector}${provenance.threshold == null ? "" : ` · ${t("provenance.threshold", { value: num(provenance.threshold, 2) })}`}`
          : t("provenance.noDetector"),
    ],
    [
      t("provenance.capacity"),
      t("provenance.sqmPerSpace", { value: num(provenance.sqmPerSpace) }),
    ],
    ...(prices === undefined
      ? []
      : ([
          [
            t("provenance.prices"),
            prices
              ? t("provenance.pricesUntil", {
                  source: provenance.synthetic
                    ? t("example.name")
                    : prices.sourceName,
                  date: isoDate(prices.to),
                })
              : t("provenance.noPrices"),
          ],
          [
            t("provenance.market"),
            provenance.market
              ? provenance.market.symbol
              : t("provenance.noMarket"),
          ],
        ] as Array<[string, React.ReactNode]>)),
  ];

  return (
    <section
      aria-label={t("provenance.title")}
      className="space-y-2 rounded-lg border bg-muted/30 px-4 py-3 text-xs"
    >
      <dl className="flex flex-wrap gap-x-5 gap-y-1">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {totals.excluded > 0 && (
          <div className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">
              {t("provenance.excluded")}
            </dt>
            <dd className="flex items-center gap-1">
              {num(totals.excluded)}
              {totals.images === 0 && mainReason && (
                <span>
                  {t("provenance.mostly", {
                    reason: t(`exclusion.${mainReason}`),
                  })}
                </span>
              )}
              <InfoButton label={t("provenance.excluded")}>
                <ul className="space-y-1">
                  {excluded.map(([reason, count]) => (
                    <li key={reason} className="flex justify-between gap-3">
                      <span>{t(`exclusion.${reason}`)}</span>
                      <span className="tabular">{num(count)}</span>
                    </li>
                  ))}
                </ul>
              </InfoButton>
            </dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-1.5">
        {provenance.synthetic && (
          <Badge variant="warning">{t("example.synthetic")}</Badge>
        )}
        {totals.pilot > 0 && (
          <Badge variant="warning">{t("provenance.pilotBadge")}</Badge>
        )}
        {limits.map((limit) => (
          <Badge key={limit} variant="outline" className="font-normal">
            {t(`limitation.${limit}`)}
          </Badge>
        ))}
      </div>
    </section>
  );
}
