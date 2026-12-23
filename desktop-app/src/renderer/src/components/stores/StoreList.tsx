import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Store, StoreOccupancy } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { fillColor } from "@renderer/lib/fillScale";
import { num, percent } from "@renderer/lib/format";
import { cn } from "@renderer/lib/utils";

/** Rows of the list drawn at once. */
const PAGE = 200;

/** The stores beside the map, each with the fill in its latest image. */
export function StoreList({
  stores,
  byStore,
  selectedId,
  onSelect,
}: Readonly<{
  stores: readonly Store[];
  byStore: ReadonlyMap<string, StoreOccupancy>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [more, setMore] = useState(PAGE);
  const at = stores.findIndex((s) => s.id === selectedId);
  // A store opened elsewhere may be far down, beyond what is drawn at first.
  const shown = Math.max(more, Math.ceil((at + 1) / PAGE) * PAGE);
  const selected = useRef<HTMLLIElement>(null);
  useEffect(() => {
    selected.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
      {stores.slice(0, shown).map((store) => {
        const latest = byStore.get(store.id)?.latest;
        const color = fillColor(latest?.fill);
        return (
          <li
            key={store.id}
            ref={store.id === selectedId ? selected : undefined}
          >
            <Button
              variant="ghost"
              aria-current={store.id === selectedId || undefined}
              className={cn(
                "h-auto w-full justify-start gap-2 px-2 py-1.5 text-left font-normal",
                store.id === selectedId && "bg-accent",
              )}
              onClick={() => onSelect(store.id)}
            >
              <span
                aria-hidden
                className={cn(
                  "size-3 shrink-0 rounded-full border",
                  !color && "border-2 border-muted-foreground",
                )}
                style={{ background: color ?? undefined }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{store.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[
                    // Most names begin with the chain's.
                    !store.name.startsWith(store.chain) && store.chain,
                    // Without an address the place tells them apart.
                    store.address ??
                      `${num(store.lat, 2)} / ${num(store.lon, 2)}`,
                    store.state,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="tabular text-xs">{percent(latest?.fill)}</span>
            </Button>
          </li>
        );
      })}
      {stores.length > shown && (
        <li className="p-2">
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => setMore(shown + PAGE)}
          >
            {t("common.showMore", { count: stores.length - shown })}
          </Button>
        </li>
      )}
      {stores.length === 0 && (
        <li className="p-4 text-center text-sm text-muted-foreground">
          {t("common.noResults")}
        </li>
      )}
    </ul>
  );
}
