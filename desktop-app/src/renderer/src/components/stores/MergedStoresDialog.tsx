import { useTranslation } from "react-i18next";
import { haversineM } from "@shared/geo";
import type { MergedStore } from "@shared/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { num } from "@renderer/lib/format";
import { useViewStore } from "@renderer/store/viewStore";

/** Which stores were not added, and the store each was taken for. */
export function MergedStoresDialog({
  stores,
  total,
}: Readonly<{
  stores: readonly MergedStore[];
  /** All of them; the main process names the first hundred. */
  total: number;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const place = ({
    name,
    address,
    lat,
    lon,
  }: MergedStore["of"]): React.JSX.Element => (
    <TableCell className="whitespace-normal">
      {name}
      <span className="block text-xs text-muted-foreground">
        {address ?? `${num(lat, 5)}, ${num(lon, 5)}`}
      </span>
    </TableCell>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && setView({ merged: null })}>
      <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>{t("merged.title")}</DialogTitle>
          <DialogDescription>{t("merged.text")}</DialogDescription>
        </DialogHeader>
        <div
          className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          role="region"
          aria-label={t("merged.title")}
          // The list has nothing to focus: without this no key scrolls it.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("merged.left")}</TableHead>
                <TableHead>{t("merged.of")}</TableHead>
                <TableHead className="text-right">
                  {t("merged.apart")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stores.map((store) => (
                <TableRow key={store.index}>
                  {place(store)}
                  {place(store.of)}
                  <TableCell className="tabular text-right">
                    {t("merged.metres", {
                      value: num(
                        Math.round(
                          haversineM(
                            store.lat,
                            store.lon,
                            store.of.lat,
                            store.of.lon,
                          ),
                        ),
                      ),
                    })}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {total > stores.length && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t("merged.more", { formatted: num(total - stores.length) })}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
