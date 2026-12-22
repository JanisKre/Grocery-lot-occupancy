import i18n from "@renderer/i18n";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { errorReason, notify } from "./notify";

/**
 * Shows a watchlist file the user opened from Finder or Explorer, once
 * `ready` (the watchlists of the start are loaded, which would otherwise
 * replace it again). Returns the unsubscribe.
 */
export function followOpenedWatchlists(ready: Promise<unknown>): () => void {
  return window.api.onWatchlistOpened(({ fileName, watchlist, error }) => {
    if (watchlist)
      void ready
        .then(() => useWatchlistStore.getState().show(watchlist))
        .then(() =>
          notify.success(i18n.t("watchlist.opened", { name: fileName })),
        )
        .catch((e: unknown) => notify.failed(e));
    else
      notify.error(i18n.t("watchlist.openFailed", { name: fileName }), {
        description: errorReason(error),
      });
  });
}
