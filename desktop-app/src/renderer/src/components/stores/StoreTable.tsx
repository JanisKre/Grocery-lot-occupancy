import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { lotEstimated, lotUnanswered } from "@shared/analysis/admissibility";
import type { Store, StoreOccupancy } from "@shared/types";
import { SelectField } from "@renderer/components/common/SelectField";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { isoDate, MISSING, num, percent } from "@renderer/lib/format";
import { needsLotCheck } from "@renderer/lib/lotCheck";
import { startAnalysis } from "@renderer/lib/useAnalyse";
import { useRunningJob } from "@renderer/store/jobStore";
import { useViewStore } from "@renderer/store/viewStore";

const PAGE = 50;
const ALL = "*";

const SORTS = [
  "name",
  "chain",
  "state",
  "capacity",
  "latest",
  "date",
  "typical",
  "images",
] as const;
type Sort = (typeof SORTS)[number];

interface Row {
  store: Store;
  occupancy: StoreOccupancy | undefined;
}

function sortValue(
  { store, occupancy }: Row,
  sort: Sort,
): string | number | null {
  switch (sort) {
    case "name":
      return store.name.toLowerCase();
    case "chain":
      return store.chain.toLowerCase();
    case "state":
      return store.state;
    case "capacity":
      return occupancy?.capacity ?? null;
    case "latest":
      return occupancy?.latest?.fill ?? null;
    case "date":
      return occupancy?.latest?.capturedAt ?? null;
    case "typical":
      return occupancy?.typicalFill ?? null;
    case "images":
      return occupancy?.usable ?? null;
  }
}

/** What a store still needs, or that it is fine. */
function statusKey({ store, occupancy }: Row): string {
  if (!store.lot && store.lotLookup) return "noOutline";
  if (store.ownLot === false) return "shared";
  if (!occupancy || occupancy.images === 0) return "notCounted";
  if (occupancy.awaitsMap) return "mapSilent";
  if (lotEstimated(store)) return "estimated";
  if (lotUnanswered(store)) return "unanswered";
  if (occupancy.leftOut === "no-quarters" && occupancy.fillImages > 0)
    return "noQuarters";
  if (occupancy.usable === 0) return "noneUsable";
  return "ok";
}

/** The map still owes an answer: asking it comes before checking the lot. */
function asksMap(occupancy: StoreOccupancy | undefined): boolean {
  return occupancy != null && occupancy.awaitsMap && occupancy.counted > 0;
}

/** Every store with its fill; missing values sort last. */
export function StoreTable({
  stores,
  byStore,
}: Readonly<{
  stores: readonly Store[];
  byStore: ReadonlyMap<string, StoreOccupancy>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { openStore, showStore } = useViewStore();
  const running = useRunningJob("analyse") != null;
  const [query, setQuery] = useState("");
  const [chosenChain, setChain] = useState(ALL);
  const [state, setState] = useState(ALL);
  const [sort, setSort] = useState<Sort>("name");
  const [descending, setDescending] = useState(false);
  const [page, setPage] = useState(0);

  const options = useMemo(() => {
    const unique = (values: Array<string | null>): string[] =>
      [...new Set(values.filter((v) => v != null))].sort((a, b) =>
        a.localeCompare(b),
      );
    return {
      chains: unique(stores.map((s) => s.chain)),
      states: unique(stores.map((s) => s.state)),
    };
  }, [stores]);
  // The chosen chain may have been removed from the list.
  const chain = options.chains.includes(chosenChain) ? chosenChain : ALL;
  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return stores
      .filter(
        (s) =>
          (chain === ALL || s.chain === chain) &&
          (state === ALL || s.state === state) &&
          words.every((w) =>
            `${s.name} ${s.address ?? ""}`.toLowerCase().includes(w),
          ),
      )
      .map((store): Row => ({ store, occupancy: byStore.get(store.id) }))
      .map((row) => ({ row, value: sortValue(row, sort) }))
      .sort((a, b) => {
        if (a.value == null || b.value == null)
          return Number(a.value == null) - Number(b.value == null);
        const order =
          typeof a.value === "string"
            ? a.value.localeCompare(String(b.value), undefined, {
                numeric: true,
              })
            : a.value - Number(b.value);
        return descending ? -order : order;
      })
      .map(({ row }) => row);
  }, [stores, byStore, query, chain, state, sort, descending]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);

  return (
    <section aria-label={t("nav.stores")} className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            className="h-8 w-52 pl-8"
            value={query}
            aria-label={t("map.search")}
            placeholder={t("map.search")}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
        </div>
        <SelectField
          label={t("table.chain")}
          value={chain}
          onChange={(value) => {
            setChain(value);
            setPage(0);
          }}
          options={[
            { value: ALL, label: t("filter.allChains") },
            ...options.chains.map((v) => ({ value: v, label: v })),
          ]}
        />
        {options.states.length > 0 && (
          <SelectField
            label={t("store.field.state")}
            value={state}
            className="min-w-28"
            onChange={(value) => {
              setState(value);
              setPage(0);
            }}
            options={[
              { value: ALL, label: t("filter.allStates") },
              ...options.states.map((v) => ({ value: v, label: v })),
            ]}
          />
        )}
      </div>
      <Table className="tabular">
        <TableHeader>
          <TableRow>
            {SORTS.map((column, index) => {
              const on = sort === column;
              const Arrow = descending ? ArrowDown : ArrowUp;
              const right = index >= 3;
              return (
                <TableHead
                  key={column}
                  className={right ? "text-right" : undefined}
                  aria-sort={
                    on ? (descending ? "descending" : "ascending") : "none"
                  }
                >
                  <Button
                    variant="ghost"
                    size="xs"
                    className={right ? "-mr-2.5" : "-ml-2.5"}
                    onClick={() => {
                      setDescending(on ? !descending : right);
                      setSort(column);
                      setPage(0);
                    }}
                  >
                    {t(`occupancy.column.${column}`)}
                    {on && <Arrow />}
                  </Button>
                </TableHead>
              );
            })}
            <TableHead className="align-middle text-xs">
              {t("table.status")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows
            .slice(current * PAGE, (current + 1) * PAGE)
            .map(({ store, occupancy }) => (
              <TableRow key={store.id}>
                <TableCell className="max-w-64">
                  <Button
                    variant="link"
                    size="inline"
                    className="max-w-full"
                    onClick={() => showStore(store.id)}
                  >
                    <span className="truncate">{store.name}</span>
                  </Button>
                </TableCell>
                <TableCell>{store.chain}</TableCell>
                <TableCell>{store.state ?? MISSING}</TableCell>
                <TableCell className="text-right">
                  {num(occupancy?.capacity)}
                </TableCell>
                <TableCell className="text-right">
                  {percent(occupancy?.latest?.fill)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {isoDate(occupancy?.latest?.capturedAt)}
                </TableCell>
                <TableCell className="text-right">
                  {percent(occupancy?.typicalFill)}
                </TableCell>
                <TableCell className="text-right">
                  {num(occupancy?.usable ?? 0)} / {num(occupancy?.images ?? 0)}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {t(`occupancy.status.${statusKey({ store, occupancy })}`)}
                  {asksMap(occupancy) && (
                    <Button
                      variant="link"
                      size="inline"
                      className="block text-xs"
                      disabled={running}
                      onClick={() => startAnalysis([store.id])}
                    >
                      {t("hint.askMap")}
                    </Button>
                  )}
                  {!asksMap(occupancy) &&
                    store.source !== "synthetic" &&
                    needsLotCheck(store) && (
                      <Button
                        variant="link"
                        size="inline"
                        className="block text-xs"
                        onClick={() =>
                          openStore(
                            store.id,
                            "lot",
                            lotEstimated(store) ? "draw" : undefined,
                          )
                        }
                      >
                        {t(
                          lotEstimated(store)
                            ? "lot.draw"
                            : "store.checkOutline",
                        )}
                      </Button>
                    )}
                  {(occupancy?.toConfirm ?? 0) > 0 && (
                    <Button
                      variant="link"
                      size="inline"
                      className="block text-left text-xs whitespace-normal"
                      onClick={() => openStore(store.id, "time", "confirm")}
                    >
                      {t("hint.absent", {
                        count: occupancy!.toConfirm,
                        formatted: num(occupancy!.toConfirm),
                      })}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          {rows.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={SORTS.length + 1}
                className="py-6 text-center text-muted-foreground"
              >
                {t("common.noResults")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 border-t p-2 text-xs">
          <span className="tabular mr-1 text-muted-foreground" role="status">
            {t("common.range", {
              from: num(current * PAGE + 1),
              to: num(Math.min(rows.length, (current + 1) * PAGE)),
              total: num(rows.length),
            })}
          </span>
          <Button
            variant="outline"
            size="xs"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            {t("common.previous")}
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {t("common.next")}
          </Button>
        </div>
      )}
    </section>
  );
}
