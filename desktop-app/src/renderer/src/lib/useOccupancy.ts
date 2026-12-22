import type { TFunction } from "i18next";
import { useMemo } from "react";
import type { StoreOccupancy } from "@shared/types";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";
import { num } from "./format";
import { useQuery } from "./useQuery";

/** Why a store has no fill rate: nothing counted yet, or nothing usable. */
export function withoutFill(
  t: TFunction,
  occupancy: StoreOccupancy | undefined,
): string {
  return occupancy && occupancy.counted > 0
    ? t("map.noneUsable", { formatted: num(occupancy.counted) })
    : t("map.notCounted");
}

/** Fill of every store of the open watchlist, by store id. */
export function useOccupancy(): {
  byStore: ReadonlyMap<string, StoreOccupancy>;
  loading: boolean;
  error: unknown;
} {
  const watchlistId = useWatchlistStore((s) => s.active?.id);
  const key = useWatchlistKey();
  const { data, loading, error } = useQuery(key, () =>
    window.api.storeOccupancy({ watchlistId: watchlistId! }),
  );
  const byStore = useMemo(
    () => new Map((data ?? []).map((o) => [o.storeId, o])),
    [data],
  );
  return { byStore, loading: loading && !data, error };
}
