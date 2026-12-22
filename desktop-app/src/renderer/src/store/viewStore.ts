import { create } from "zustand";
import type {
  AnalysisQuery,
  Knowledge,
  MergedStore,
  PriceRole,
  ReturnWindow,
} from "@shared/types";

/**
 * What the window shows: open dialogs, the selected store and chain, and
 * how the share-price page is set. Lives while the app runs; nothing here
 * changes a figure that is stored.
 */

export type AddStoresTab = "chains" | "file" | "address";
export type StoreTab = "time" | "lot" | "sources";
/** Open to draw the outline, or at the image that waits for an answer. */
export type StoreAim = "draw" | "confirm";

interface ViewState {
  chatOpen: boolean;
  paletteOpen: boolean;
  modelWizardOpen: boolean;
  exportOpen: boolean;
  addStores: AddStoresTab | null;
  /** Stores that were not added because they are there already. */
  merged: { stores: MergedStore[]; total: number } | null;
  /** The price import, for a chain's ticker or the market series. */
  priceImport: { symbol: string; role: PriceRole } | null;
  /** The large moves of a stored series, to be confirmed or not. */
  priceJumps: { symbol: string; role: PriceRole } | null;
  /** The store whose details are open. */
  store: { id: string; tab: StoreTab; aim?: StoreAim } | null;
  /** The chain-quarter whose stores and images are open. */
  quarter: { ticker: string; periodEnd: string } | null;

  /** Selected on the map and in its list. */
  selectedStoreId: string | null;
  /** The chain of the share-price page; stays until another is chosen. */
  ticker: string | null;
  window: ReturnWindow;
  knowledge: Knowledge;
  showThin: boolean;
  /** Show held-out quarters of chains whose held-out period was opened. */
  includeHeldOut: boolean;

  set: (partial: Partial<Omit<ViewState, "set" | "openStore">>) => void;
  openStore: (id: string, tab?: StoreTab, aim?: StoreAim) => void;
}

export const useViewStore = create<ViewState>((set) => ({
  chatOpen: false,
  paletteOpen: false,
  modelWizardOpen: false,
  exportOpen: false,
  addStores: null,
  merged: null,
  priceImport: null,
  priceJumps: null,
  store: null,
  quarter: null,
  selectedStoreId: null,
  ticker: null,
  window: "announcement",
  knowledge: "hindsight",
  showThin: false,
  includeHeldOut: false,
  set: (partial) => set(partial),
  openStore: (id, tab = "time", aim) =>
    set({
      store: { id, tab, ...(aim && { aim }) },
      selectedStoreId: id,
    }),
}));

/**
 * What the figures are asked for. None of a fiscal quarter's images is
 * published before it begins, so there the choice of images does not apply;
 * it comes back with the next window.
 */
export function useAnalysisSettings(): Omit<AnalysisQuery, "watchlistId"> {
  const window = useViewStore((s) => s.window);
  const chosen = useViewStore((s) => s.knowledge);
  const includeHeldOut = useViewStore((s) => s.includeHeldOut);
  return {
    window,
    knowledge: window === "quarter" ? "hindsight" : chosen,
    includeHeldOut,
  };
}
