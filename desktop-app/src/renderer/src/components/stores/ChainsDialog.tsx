import { useMemo, useState } from "react";
import { Plus, Store as StoreIcon, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Label } from "@renderer/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useOccupancy } from "@renderer/lib/useOccupancy";
import { useQuery } from "@renderer/lib/useQuery";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";

interface Chain {
  /** The ticker; the name for a chain without one. */
  id: string;
  name: string;
  ticker: string | null;
  storeIds: string[];
  counted: number;
}

/** Every chain of the list, with what is stored of it, to remove or add to. */
export function ChainsDialog(): React.JSX.Element {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const stores = useWatchlistStore((s) => s.active?.stores);
  const { removeStores, touch } = useWatchlistStore.getState();
  const { byStore } = useOccupancy();
  const key = useWatchlistKey();
  const prices = useQuery(key, () => window.api.priceStatus());
  const [removing, setRemoving] = useState<Chain | null>(null);
  const [withPrices, setWithPrices] = useState(false);

  const chains = useMemo((): Chain[] => {
    const byId = new Map<string, Chain>();
    for (const store of stores ?? []) {
      const id = store.ticker ?? store.chain;
      const chain = byId.get(id) ?? {
        id,
        name: store.chain,
        ticker: store.ticker ?? null,
        storeIds: [],
        counted: 0,
      };
      chain.storeIds.push(store.id);
      chain.counted += byStore.get(store.id)?.counted ?? 0;
      byId.set(id, chain);
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [stores, byStore]);
  const pricesOf = (chain: Chain): string | undefined =>
    prices.data?.series.find(
      (s) => s.role === "chain" && s.symbol === chain.ticker,
    )?.to;

  async function remove(chain: Chain): Promise<void> {
    await removeStores(chain.storeIds);
    if (withPrices && chain.ticker) {
      await window.api.removePrices({ symbol: chain.ticker, role: "chain" });
      touch();
    }
    notify.success(t("chains.removed", { chain: chain.name }));
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && setView({ chains: false })}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("chains.title")}</DialogTitle>
            <DialogDescription>{t("chains.text")}</DialogDescription>
          </DialogHeader>
          {chains.length === 0 ? (
            <EmptyState compact icon={StoreIcon} title={t("chains.none")} />
          ) : (
            <div className="max-h-[50vh] overflow-y-auto">
              <Table className="tabular">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("table.chain")}</TableHead>
                    <TableHead className="text-right">
                      {t("nav.stores")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("chains.counted")}
                    </TableHead>
                    <TableHead>{t("chains.pricesTo")}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t("common.actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {chains.map((chain) => (
                    <TableRow key={chain.id}>
                      <TableCell>
                        <p className="font-medium">{chain.name}</p>
                        {chain.ticker && (
                          <p className="text-xs text-muted-foreground">
                            {chain.ticker}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {num(chain.storeIds.length)}
                      </TableCell>
                      <TableCell className="text-right">
                        {num(chain.counted)}
                      </TableCell>
                      <TableCell>{isoDate(pricesOf(chain))}</TableCell>
                      <TableCell className="text-right">
                        <HintButton
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("chains.removeOf", {
                            chain: chain.name,
                          })}
                          onClick={() => {
                            setWithPrices(false);
                            setRemoving(chain);
                          }}
                        >
                          <Trash2 />
                        </HintButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setView({ chains: false, addStores: "chains" })}
            >
              <Plus />
              {t("start.addStores")}
            </Button>
            <Button onClick={() => setView({ chains: false })}>
              {t("common.done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {removing && (
        <ConfirmDialog
          open
          onOpenChange={() => setRemoving(null)}
          title={t("chains.removeTitle", { chain: removing.name })}
          description={
            <>
              {t("chains.removeText", {
                count: removing.storeIds.length,
                formatted: num(removing.storeIds.length),
                images: num(removing.counted),
              })}
              {pricesOf(removing) && (
                <Label className="mt-3 font-normal text-foreground">
                  <Checkbox
                    checked={withPrices}
                    onCheckedChange={(next) => setWithPrices(next === true)}
                  />
                  {t("chains.withPrices")}
                </Label>
              )}
            </>
          }
          action={t("chains.remove")}
          onConfirm={() => remove(removing)}
        />
      )}
    </>
  );
}
