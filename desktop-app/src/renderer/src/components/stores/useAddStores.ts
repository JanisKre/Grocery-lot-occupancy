import { useState } from "react";
import { useTranslation } from "react-i18next";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { startAnalysis } from "@renderer/lib/useAnalyse";
import { useJobStore } from "@renderer/store/jobStore";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistStore,
  type NewStore,
} from "@renderer/store/watchlistStore";

/**
 * Adds stores to the open watchlist, or to a new one when none is open or
 * the example is, which takes no real stores, and starts their analysis.
 */
export function useAddStores(): {
  /** The watchlist they go to; null: a new one. */
  target: string | null;
  /** Stores it holds already. */
  held: number;
  busy: boolean;
  /** `name`: always into a new watchlist called that. */
  add: (stores: readonly NewStore[], name?: string) => Promise<void>;
} {
  const { t } = useTranslation();
  const active = useWatchlistStore((s) => s.active);
  const { addStores, create, open, remove } = useWatchlistStore.getState();
  const setView = useViewStore((s) => s.set);
  const [busy, setBusy] = useState(false);
  const target = active && !active.synthetic ? active.name : null;

  /** Into an empty watchlist, so that merged stores are reported here too. */
  async function addToNew(
    stores: readonly NewStore[],
    name = t("watchlist.defaultName"),
  ): ReturnType<typeof addStores> {
    const before = active?.id;
    const created = await create(name);
    try {
      return await addStores([...stores]);
    } catch (error) {
      // Leave no empty watchlist behind.
      await remove(created.id);
      if (before) await open(before);
      throw error;
    }
  }

  async function add(
    stores: readonly NewStore[],
    name?: string,
  ): Promise<void> {
    setBusy(true);
    try {
      const { added, duplicates, merged } = await (target == null ||
      name != null
        ? addToNew(stores, name)
        : addStores([...stores]));
      const done = t("add.done", { count: added, formatted: num(added) });
      if (duplicates === 0) notify.success(done);
      else
        // Stays until it is closed: a store merged by mistake is lost.
        notify.warning(done, {
          description: t("add.duplicates", {
            count: duplicates,
            formatted: num(duplicates),
          }),
          action: {
            label: t("merged.show"),
            onClick: () =>
              setView({ merged: { stores: merged, total: duplicates } }),
          },
          duration: Infinity,
        });
      setView({ addStores: null });
      const { jobs } = useJobStore.getState();
      // A running analysis is not interrupted; the page offers the rest after.
      if (added > 0 && !Object.values(jobs).some((j) => j.state === "running"))
        startAnalysis();
    } catch (error) {
      notify.failed(error, t("add.failed"));
    } finally {
      setBusy(false);
    }
  }
  const held = target == null ? 0 : active!.stores.length;
  return { target, held, busy, add };
}
