import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { useOccupancy } from "./useOccupancy";

/** What is found and counted at a chain's stores, usable or not. */
export interface ChainCounts {
  stores: number;
  /** Stores with images. */
  pictured: number;
  images: number;
  counted: number;
  vehicles: number;
}

export function useChainCounts(ticker: string | null): ChainCounts {
  const stores = useWatchlistStore((s) => s.active?.stores);
  const { byStore } = useOccupancy();
  const own = stores?.filter((s) => s.ticker === ticker) ?? [];
  const figures = own.flatMap((s) => byStore.get(s.id) ?? []);
  const sum = (key: "images" | "counted" | "vehicles"): number =>
    figures.reduce((total, f) => total + f[key], 0);
  return {
    stores: own.length,
    pictured: figures.filter((f) => f.images > 0).length,
    images: sum("images"),
    counted: sum("counted"),
    vehicles: sum("vehicles"),
  };
}
