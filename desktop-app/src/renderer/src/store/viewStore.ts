import { create } from "zustand";
import type {
  AnalysisQuery,
  FillBasis,
  Knowledge,
  MergedStore,
  PriceRole,
  ReturnWindow,
} from "@shared/types";

/**
 * What the window shows: open dialogs, the selected store and chain, and
 * how the figures are asked for. Lives while the app runs; nothing here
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
  /** The list of chains, to remove one. */
  chains: boolean;
  /** Loading prices, for a chain or the market; `file`: from a file. */
  priceImport: { symbol: string; role: PriceRole; file?: boolean } | null;
  /** The large moves of a stored series, to be confirmed or not. */
  priceJumps: { symbol: string; role: PriceRole } | null;
  /** The store whose details are open. */
  store: { id: string; tab: StoreTab; aim?: StoreAim } | null;
  /** The chain-quarter whose stores and images are open. */
  quarter: { ticker: string; periodEnd: string } | null;

  /** The stores page: as a map or as a table. */
  storesView: "map" | "table";
  /** The store the stores page shows from above. */
  selectedStoreId: string | null;
  /** Its image (scene key) to show first; null: the one it opens with. */
  shownScene: string | null;
  /** The chain of the first page; stays until another is chosen. */
  ticker: string | null;
  window: ReturnWindow;
  knowledge: Knowledge;
  /** How a fill is held against other days: as counted, or adjusted. */
  measure: FillBasis;
  showThin: boolean;
  /** Show held-out quarters of chains whose held-out period was opened. */
  includeHeldOut: boolean;

  set: (
    partial: Partial<Omit<ViewState, "set" | "openStore" | "showStore">>,
  ) => void;
  /** Opens the details of a store over the page. */
  openStore: (id: string, tab?: StoreTab, aim?: StoreAim) => void;
  /** Selects a store for the stores page; the caller goes there. */
  showStore: (id: string, scene?: string) => void;
}

export const useViewStore = create<ViewState>((set) => ({
  chatOpen: false,
  paletteOpen: false,
  modelWizardOpen: false,
  exportOpen: false,
  addStores: null,
  merged: null,
  chains: false,
  priceImport: null,
  priceJumps: null,
  store: null,
  quarter: null,
  storesView: "map",
  selectedStoreId: null,
  shownScene: null,
  ticker: null,
  window: "announcement",
  knowledge: "hindsight",
  measure: "fill",
  showThin: true,
  includeHeldOut: false,
  set: (partial) => set(partial),
  openStore: (id, tab = "time", aim) =>
    set({
      store: { id, tab, ...(aim && { aim }) },
    }),
  showStore: (id, scene) =>
    set({ selectedStoreId: id, shownScene: scene ?? null, store: null }),
}));

/**
 * What the figures are asked for. None of a fiscal quarter's images is
 * published before it begins, so there the choice of images does not apply;
 * it comes back with the next window.
 */
export function useAnalysisSettings(): Required<
  Omit<AnalysisQuery, "watchlistId">
> {
  const window = useViewStore((s) => s.window);
  const chosen = useViewStore((s) => s.knowledge);
  const includeHeldOut = useViewStore((s) => s.includeHeldOut);
  const measure = useViewStore((s) => s.measure);
  return {
    window,
    knowledge: window === "quarter" ? "hindsight" : chosen,
    includeHeldOut,
    measure,
  };
}
