import { useTranslation } from "react-i18next";
import type { RegionCoverage } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { num, percent } from "@renderer/lib/format";

/**
 * Where the compared stores are, against all of the list. Left out while no
 * store's state is known, since the table would then say nothing.
 */
export function Regions({
  regions,
}: Readonly<{ regions: RegionCoverage }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const paired = regions.reduce((sum, r) => sum + r.paired, 0);
  if (paired === 0 || regions.every((r) => r.region === "unknown")) return null;
  const stores = regions.reduce((sum, r) => sum + r.stores, 0);
  return (
    <Disclosure
      title={t("regions.title")}
      summary={t("regions.summary", {
        paired: num(paired),
        stores: num(stores),
      })}
    >
      <div className="space-y-3" data-testid="regions">
        <p className="text-sm">{t("regions.text")}</p>
        <Table className="tabular">
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">{t("regions.region")}</TableHead>
              <TableHead className="text-right text-xs">
                {t("regions.stores")}
              </TableHead>
              <TableHead className="text-right text-xs">
                {t("regions.paired")}
              </TableHead>
              <TableHead className="text-right text-xs">
                {t("regions.share")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {regions.map((r) => (
              <TableRow key={r.region}>
                <TableCell>{t(`regions.name.${r.region}`)}</TableCell>
                <TableCell className="text-right">{num(r.stores)}</TableCell>
                <TableCell className="text-right">{num(r.paired)}</TableCell>
                <TableCell className="text-right">
                  {percent((100 * r.paired) / r.stores)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Disclosure>
  );
}
