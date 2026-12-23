import { useMemo, useState } from "react";
import { List, ListChecks, Map as MapIcon, Plus, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AnalyseButton } from "@renderer/components/layout/AnalyseButton";
import { StoresMap } from "@renderer/components/map/StoresMap";
import { SelectField } from "@renderer/components/common/SelectField";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { num } from "@renderer/lib/format";
import { storesToAnswer, toAnswer } from "@renderer/lib/lotCheck";
import { startAnalysis, useAnalyse } from "@renderer/lib/useAnalyse";
import { useOccupancy } from "@renderer/lib/useOccupancy";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";
import { CountingAccuracy } from "./CountingAccuracy";
import { StoreList } from "./StoreList";
import { StoreTable } from "./StoreTable";
import { StoreView } from "./StoreView";

const ALL = "*";

/**
 * Every store of the list, as a map or as a table. A chosen store takes the
 * place of the map with its own lot from above.
 */
export function StoresPage(): React.JSX.Element {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active)!;
  const key = useWatchlistKey();
  const { storesView, selectedStoreId, ticker, set, showStore, openStore } =
    useViewStore();
  const { byStore } = useOccupancy();
  const { counted, total, silent, running } = useAnalyse();
  const [query, setQuery] = useState("");
  const [chosenChain, setChain] = useState(ALL);
  const { stores: all, synthetic } = watchlist;

  const chains = useMemo(
    () =>
      [...new Set(all.map((s) => s.chain))].sort((a, b) => a.localeCompare(b)),
    [all],
  );
  // The chosen chain may have been removed from the list.
  const chain = chains.includes(chosenChain) ? chosenChain : ALL;
  const stores = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((s) => {
      if (chain !== ALL && s.chain !== chain) return false;
      const text = [s.name, s.chain, s.banner, s.ticker, s.address, s.state]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [all, query, chain]);
  // The example's places are invented, so there is no map of them: a store of
  // the chain in question stands there instead.
  const selected =
    all.find((s) => s.id === selectedStoreId) ??
    (synthetic && storesView === "map"
      ? (all.find((s) => s.ticker === ticker) ?? all[0])
      : undefined);
  const backToAll = (): void =>
    set({
      selectedStoreId: null,
      shownScene: null,
      ...(synthetic && { storesView: "table" as const }),
    });
  const waiting = synthetic ? [] : storesToAnswer(all, byStore);
  const beside = selected != null || storesView === "map";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* A store has a line of its own, with the way back. */}
      {!selected && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={storesView}
            aria-label={t("stores.view")}
            onValueChange={(value) => {
              if (value !== "map" && value !== "table") return;
              // The table has a search of its own; a store opened there must
              // not be missing in the list.
              if (value === "table") {
                setQuery("");
                setChain(ALL);
              }
              set({ storesView: value, selectedStoreId: null });
            }}
          >
            <ToggleGroupItem value="map" className="gap-1.5 px-3">
              <MapIcon />
              {t("stores.map")}
            </ToggleGroupItem>
            <ToggleGroupItem value="table" className="gap-1.5 px-3">
              <List />
              {t("stores.table")}
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="tabular text-sm" role="status">
            {t("stores.counted", {
              count: total,
              done: num(counted),
              formatted: num(total),
            })}
          </p>
          <AnalyseButton compact />
          {!synthetic && (
            <div className="ml-auto flex gap-2">
              {all.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => set({ chains: true })}
                >
                  <ListChecks />
                  {t("chains.title")}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => set({ addStores: "chains" })}
              >
                <Plus />
                {t("start.addStores")}
              </Button>
            </div>
          )}
          {silent.length > 0 && (
            <p className="basis-full text-xs text-muted-foreground">
              {t("stores.mapSilent", {
                count: silent.length,
                formatted: num(silent.length),
              })}{" "}
              <Button
                variant="link"
                size="inline"
                className="text-xs"
                disabled={running != null}
                onClick={() => startAnalysis(silent)}
              >
                {t("hint.askMap")}
              </Button>
            </p>
          )}
          {waiting.length > 0 && (
            <p className="basis-full text-xs text-muted-foreground">
              {t("stores.waiting", {
                count: waiting.length,
                formatted: num(waiting.length),
              })}{" "}
              <Button
                variant="link"
                size="inline"
                className="text-xs"
                onClick={() => {
                  const [first] = waiting;
                  const { tab, aim } = toAnswer(first, byStore.get(first.id))!;
                  openStore(first.id, tab, aim);
                }}
              >
                {t("hint.answer")}
              </Button>
            </p>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {beside && (
          <aside className="flex w-64 shrink-0 flex-col border-r">
            <div className="space-y-2 border-b p-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  type="search"
                  className="h-8 pl-8"
                  value={query}
                  aria-label={t("map.search")}
                  placeholder={t("map.search")}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              {chains.length > 1 && (
                <SelectField
                  label={t("table.chain")}
                  className="w-full"
                  value={chain}
                  onChange={setChain}
                  options={[
                    { value: ALL, label: t("filter.allChains") },
                    ...chains.map((name) => ({ value: name, label: name })),
                  ]}
                />
              )}
            </div>
            <StoreList
              key={`${query} ${chain}`}
              stores={stores}
              byStore={byStore}
              selectedId={selected?.id ?? null}
              onSelect={(id) => showStore(id)}
            />
          </aside>
        )}
        <div className="min-w-0 flex-1">
          {selected ? (
            <StoreView key={selected.id} store={selected} onClose={backToAll} />
          ) : storesView === "map" ? (
            <StoresMap
              stores={stores}
              byStore={byStore}
              place={`${watchlist.id} ${all.length} ${chain}`}
              onSelect={(id) => showStore(id)}
            />
          ) : (
            <div className="h-full space-y-3 overflow-y-auto p-4">
              <StoreTable stores={all} byStore={byStore} />
              {!synthetic && key && counted > 0 && (
                <CountingAccuracy watchlistId={watchlist.id} revision={key} />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
