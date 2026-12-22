import { useState } from "react";
import { CirclePlay, FolderOpen, Plus, Store } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
import { notify } from "@renderer/lib/notify";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/**
 * What a page shows without stores: the three ways to get some. `empty`
 * watchlists and no watchlist at all read the same; the first way opens the
 * synthetic example, the others work with the user's own stores.
 */
export function StartScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const openExample = useWatchlistStore((s) => s.openExample);
  const importFile = useWatchlistStore((s) => s.importFile);
  const setView = useViewStore((s) => s.set);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      notify.failed(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center p-6">
      <EmptyState
        icon={Store}
        className="w-full max-w-xl"
        title={t("start.title")}
        description={
          <>
            <p>{t("start.description")}</p>
            <p className="mt-2 text-xs">{t("start.exampleNote")}</p>
          </>
        }
        action={
          <>
            <Button disabled={busy} onClick={() => void run(openExample)}>
              <CirclePlay />
              {t("start.example")}
            </Button>
            <Button
              variant="outline"
              onClick={() => setView({ addStores: "chains" })}
            >
              <Plus />
              {t("start.addStores")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void run(importFile)}
            >
              <FolderOpen />
              {t("start.openFile")}
            </Button>
          </>
        }
      />
    </div>
  );
}
