import type { TFunction } from "i18next";
import { create } from "zustand";
import type { IpcRequest } from "@shared/ipc-schema";
import type {
  MergedStore,
  Store,
  StorePatch,
  Watchlist,
  WatchlistSummary,
} from "@shared/types";
import { uiLanguage } from "@renderer/i18n";

/**
 * The watchlists and the one that is open. The main process owns the data:
 * every change goes there as a patch and its answer is taken over here.
 */

/** A store to add: any but the synthetic example's. */
export type NewStore = IpcRequest["stores:add"]["stores"][number];

const LAST_OPEN_KEY = "glo-watchlist";

interface WatchlistState {
  /** Null until the first answer. */
  list: WatchlistSummary[] | null;
  active: Watchlist | null;
  /**
   * Counts up whenever something the figures rest on changed: stores,
   * outlines, counts, reviews, prices. Queries take it into their key.
   */
  revision: number;

  init: () => Promise<void>;
  refreshList: () => Promise<void>;
  open: (watchlistId: string) => Promise<void>;
  openExample: () => Promise<void>;
  /** Creates an empty watchlist and opens it. */
  create: (name: string) => Promise<Watchlist>;
  rename: (watchlistId: string, name: string) => Promise<void>;
  remove: (watchlistId: string) => Promise<void>;
  /** Shows a watchlist the main process has just stored. */
  show: (watchlist: Watchlist) => Promise<void>;
  /** Opens a .glo file; false when the user cancelled. */
  importFile: () => Promise<boolean>;
  addStores: (stores: NewStore[]) => Promise<{
    added: number;
    duplicates: number;
    /** The first of the duplicates, with the store each repeats. */
    merged: MergedStore[];
  }>;
  updateStore: (storeId: string, patch: StorePatch) => Promise<Store>;
  removeStores: (storeIds: string[]) => Promise<void>;
  /** Takes over a changed store; `touch` tells the figures. */
  putStore: (watchlistId: string, store: Store) => void;
  touch: () => void;
}

function remember(id: string | null): void {
  if (id) localStorage.setItem(LAST_OPEN_KEY, id);
  else localStorage.removeItem(LAST_OPEN_KEY);
}

export const useWatchlistStore = create<WatchlistState>((set, get) => {
  const show = async (watchlist: Watchlist | null): Promise<void> => {
    remember(watchlist?.id ?? null);
    set((s) => ({ active: watchlist, revision: s.revision + 1 }));
    await get().refreshList();
  };
  const activeId = (): string => {
    const id = get().active?.id;
    if (!id) throw new Error("NOT_FOUND: no watchlist is open");
    return id;
  };
  /** Changes the open watchlist's stores, if it is still the same one. */
  const setStores = (id: string, change: (stores: Store[]) => Store[]): void =>
    set((s) =>
      s.active?.id === id
        ? { active: { ...s.active, stores: change(s.active.stores) } }
        : s,
    );

  return {
    list: null,
    active: null,
    revision: 0,

    init: async () => {
      const list = await window.api.listWatchlists();
      // The one that was open last, else the one changed last.
      const last = localStorage.getItem(LAST_OPEN_KEY);
      const id = list.find((w) => w.id === last)?.id ?? list[0]?.id;
      const active = id
        ? await window.api.loadWatchlist({ watchlistId: id })
        : null;
      set({ list, active });
    },
    show,
    refreshList: async () => set({ list: await window.api.listWatchlists() }),
    open: async (watchlistId) => {
      await show(await window.api.loadWatchlist({ watchlistId }));
    },
    openExample: async () => {
      await show(await window.api.createExampleWatchlist());
    },
    create: async (name) => {
      const watchlist = await window.api.createWatchlist({
        name,
        stores: [],
      });
      await show(watchlist);
      return watchlist;
    },
    rename: async (watchlistId, name) => {
      await window.api.renameWatchlist({ watchlistId, name });
      set((s) =>
        s.active?.id === watchlistId
          ? { active: { ...s.active, name: name.trim() } }
          : s,
      );
      await get().refreshList();
    },
    remove: async (watchlistId) => {
      await window.api.deleteWatchlist({ watchlistId });
      await get().refreshList();
      if (get().active?.id !== watchlistId) return;
      const next = get().list?.[0];
      await show(
        next ? await window.api.loadWatchlist({ watchlistId: next.id }) : null,
      );
    },
    importFile: async () => {
      const watchlist = await window.api.importWatchlistFile({
        locale: uiLanguage(),
      });
      if (watchlist) await show(watchlist);
      return watchlist != null;
    },
    addStores: async (stores) => {
      const id = activeId();
      const { added, duplicates, merged } = await window.api.addStores({
        watchlistId: id,
        stores,
      });
      setStores(id, (held) => [...held, ...added]);
      get().touch();
      await get().refreshList();
      return { added: added.length, duplicates, merged };
    },
    updateStore: async (storeId, patch) => {
      const id = activeId();
      const store = await window.api.updateStore({
        watchlistId: id,
        storeId,
        patch,
      });
      get().putStore(id, store);
      get().touch();
      return store;
    },
    removeStores: async (storeIds) => {
      const id = activeId();
      await window.api.removeStores({ watchlistId: id, storeIds });
      const gone = new Set(storeIds);
      setStores(id, (held) => held.filter((s) => !gone.has(s.id)));
      get().touch();
      await get().refreshList();
    },
    putStore: (watchlistId, store) =>
      setStores(watchlistId, (held) =>
        held.map((s) => (s.id === store.id ? store : s)),
      ),
    touch: () => set((s) => ({ revision: s.revision + 1 })),
  };
});

/** The name main gives the example; it is stored and not translated there. */
const EXAMPLE_NAME = "Synthetic example";

/** The example that was not renamed is called what the language calls it. */
export function watchlistName(
  t: TFunction,
  { name, synthetic }: Pick<Watchlist, "name" | "synthetic">,
): string {
  return synthetic && name === EXAMPLE_NAME ? t("example.name") : name;
}

/** The open watchlist's id and revision as part of a query key. */
export function useWatchlistKey(): string | null {
  const id = useWatchlistStore((s) => s.active?.id);
  const revision = useWatchlistStore((s) => s.revision);
  return id ? `${id} ${revision}` : null;
}
