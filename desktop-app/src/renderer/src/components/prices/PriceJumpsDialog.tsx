import { useTranslation } from "react-i18next";
import type { PriceRole } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { Label } from "@renderer/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { isoDate, signedPercent } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { heldOutJumpsText } from "@renderer/lib/priceJumps";
import { useQuery } from "@renderer/lib/useQuery";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/**
 * Asks for each day with a move above 25 % whether the share really moved
 * like that. Each answer is stored at once and can be taken back.
 */
export function PriceJumpsDialog({
  symbol,
  role,
}: Readonly<{ symbol: string; role: PriceRole }>): React.JSX.Element {
  const { t } = useTranslation();
  const revision = useWatchlistStore((s) => s.revision);
  const touch = useWatchlistStore((s) => s.touch);
  const set = useViewStore((s) => s.set);
  const { data } = useQuery(`${revision}`, () => window.api.priceStatus());
  const series = data?.series.find(
    (s) => s.symbol === symbol && s.role === role,
  );
  const jumps = series?.jumps ?? [];
  const heldOut = series && heldOutJumpsText(t, series, role);
  const close = (): void => set({ priceJumps: null });

  async function confirm(day: string, confirmed: boolean): Promise<void> {
    try {
      await window.api.confirmPriceJump({ symbol, role, day, confirmed });
      touch();
    } catch (error) {
      notify.failed(error);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[80vh] max-w-lg flex-col">
        <DialogHeader>
          <DialogTitle>{t("jumps.title", { symbol })}</DialogTitle>
          <DialogDescription>{t("jumps.text")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto rounded-lg border">
          <Table className="tabular">
            <TableHeader>
              <TableRow>
                <TableHead>{t("jumps.day")}</TableHead>
                <TableHead className="text-right">{t("jumps.move")}</TableHead>
                <TableHead>{t("jumps.real")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jumps.map((jump) => (
                <TableRow key={jump.day}>
                  <TableCell>{isoDate(jump.day)}</TableCell>
                  <TableCell className="text-right">
                    {signedPercent(jump.percent)}
                  </TableCell>
                  <TableCell>
                    <Label className="font-normal">
                      <Checkbox
                        checked={jump.confirmed}
                        onCheckedChange={(next) =>
                          void confirm(jump.day, next === true)
                        }
                      />
                      {t("jumps.real")}
                      <span className="sr-only">{isoDate(jump.day)}</span>
                    </Label>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {heldOut && <p className="text-xs text-muted-foreground">{heldOut}</p>}
        <DialogFooter>
          <Button onClick={close}>{t("common.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
