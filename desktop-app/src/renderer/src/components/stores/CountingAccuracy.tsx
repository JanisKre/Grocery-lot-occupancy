import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  COUNT_RANGE_COVERAGE,
  countRange,
  validationCsv,
  validationStats,
  VALIDATION_MAX_BIAS,
  VALIDATION_MIN_STORES,
  VALIDATION_MIN_WITHIN,
  VALIDATION_TOLERANCE,
  type CountRange,
  type ValidationSample,
  type ValidationStats,
} from "@shared/count-validation";
import { SOURCE_CLASSES } from "@shared/image-series";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { num, percent, signedPercent } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

interface Row {
  label: string;
  stats: ValidationStats;
  range: CountRange | null;
}

/**
 * How the detector's counts compare with the user's own, per kind of
 * image. It changes no figure; it says how far to trust them.
 */
export function CountingAccuracy({
  watchlistId,
  revision,
}: Readonly<{
  watchlistId: string;
  revision: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const { data, loading } = useQuery(opened ? revision : null, () =>
    window.api.countingAccuracy({ watchlistId }),
  );
  const rows = useMemo((): Row[] => {
    const samples = data ?? [];
    const row = (label: string, group: readonly ValidationSample[]): Row[] => {
      const stats = validationStats(group);
      return stats ? [{ label, stats, range: countRange(group) }] : [];
    };
    const classes = SOURCE_CLASSES.flatMap((key) =>
      row(
        t(`series.class.${key}`),
        samples.filter((s) => s.source === key),
      ),
    );
    return [...classes, ...row(t("accuracy.all"), samples)];
  }, [data, t]);

  /** The table training/us_report.py reads. */
  const copy = (): void => {
    const stores = useWatchlistStore.getState().active?.stores ?? [];
    const csv = validationCsv(
      data ?? [],
      new Map(stores.map((s) => [s.id, s])),
    );
    void notify.copy(csv, t("accuracy.copied"));
  };

  return (
    <Disclosure
      title={t("accuracy.title")}
      summary={t("accuracy.summary")}
      onOpenChange={(open) => open && setOpened(true)}
      contentClassName="space-y-3"
    >
      <p className="text-xs text-muted-foreground">
        {t("accuracy.text", {
          stores: num(VALIDATION_MIN_STORES),
          bias: percent(100 * VALIDATION_MAX_BIAS),
          within: percent(100 * VALIDATION_MIN_WITHIN),
          tolerance: percent(100 * VALIDATION_TOLERANCE),
        })}{" "}
        {t("accuracy.rangeText", {
          coverage: percent(100 * COUNT_RANGE_COVERAGE),
          stores: num(VALIDATION_MIN_STORES),
        })}
      </p>
      {loading && !data ? (
        <p role="status">{t("common.loading")}</p>
      ) : rows.length === 0 ? (
        <p>{t("accuracy.none")}</p>
      ) : (
        <Table className="tabular">
          <TableHeader>
            <TableRow>
              <TableHead>{t("accuracy.kind")}</TableHead>
              <TableHead className="text-right">
                {t("accuracy.images")}
              </TableHead>
              <TableHead className="text-right">{t("accuracy.bias")}</TableHead>
              <TableHead className="text-right">
                {t("accuracy.meanError")}
              </TableHead>
              <TableHead className="text-right">
                {t("accuracy.within")}
              </TableHead>
              <TableHead className="text-right">
                {t("accuracy.range")}
              </TableHead>
              <TableHead>{t("accuracy.verdict")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ label, stats, range }) => (
              <TableRow key={label}>
                <TableCell>{label}</TableCell>
                <TableCell className="text-right">
                  {t("accuracy.imagesOfStores", {
                    images: num(stats.images),
                    stores: num(stats.stores),
                  })}
                </TableCell>
                <TableCell className="text-right">
                  {signedPercent(stats.bias == null ? null : 100 * stats.bias)}
                </TableCell>
                <TableCell className="text-right">
                  {num(stats.meanAbsError, 1)}
                </TableCell>
                <TableCell className="text-right">
                  {percent(100 * stats.within)}
                </TableCell>
                <TableCell className="text-right">
                  {range
                    ? t("accuracy.rangeOf", {
                        value: percent(100 * range.relative),
                      })
                    : "–"}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">
                    {t(`accuracy.verdictOf.${stats.verdict}`)}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length > 0 && (
        <Button variant="outline" size="sm" onClick={copy}>
          {t("accuracy.copy")}
        </Button>
      )}
    </Disclosure>
  );
}
