import { dialog } from "electron";
import { IPC } from "@shared/ipc-channels";
import type { Watchlist } from "@shared/types";
import { saveWithDialog } from "../../services/io/save-dialog";
import { jobs } from "../../services/jobs/jobs.service";
import { openWatchlistPath } from "../../services/watchlists/open-file";
import {
  WATCHLIST_FILE_FILTER,
  watchlistFile,
} from "../../services/watchlists/watchlist-file";
import {
  addStores,
  createExample,
  createWatchlist,
  deleteWatchlist,
  editableHead,
  listWatchlists,
  loadWatchlist,
  removeStores,
  renameWatchlist,
  requireWatchlist,
  updateStore,
} from "../../services/watchlists/watchlists.service";
import { handle, mainWindow } from "../handle";

/** Watchlists, their stores, and watchlist files. */
export function registerWatchlistHandlers(): void {
  handle(IPC.listWatchlists, () => listWatchlists());
  handle(IPC.loadWatchlist, ({ watchlistId }) => loadWatchlist(watchlistId));
  handle(IPC.createWatchlist, ({ name, stores }) =>
    createWatchlist(name, stores),
  );
  handle(IPC.createExampleWatchlist, () => createExample());
  handle(IPC.renameWatchlist, ({ watchlistId, name }) =>
    renameWatchlist(watchlistId, name),
  );
  handle(IPC.deleteWatchlist, ({ watchlistId }) => {
    jobs.cancelWatchlist(watchlistId);
    deleteWatchlist(watchlistId);
  });
  handle(IPC.exportWatchlistFile, async ({ watchlistId }) => {
    editableHead(watchlistId); // the example is in every installation
    const watchlist = requireWatchlist(watchlistId);
    return {
      path: await saveWithDialog(
        mainWindow(),
        watchlist.name,
        WATCHLIST_FILE_FILTER,
        watchlistFile(watchlist),
      ),
    };
  });
  handle(IPC.importWatchlistFile, () => openWatchlistFile());

  handle(IPC.addStores, ({ watchlistId, stores }) =>
    addStores(watchlistId, stores),
  );
  handle(IPC.updateStore, ({ patch, ...ref }) => updateStore(ref, patch));
  handle(IPC.removeStores, ({ watchlistId, storeIds }) =>
    removeStores(watchlistId, storeIds),
  );
}

async function openWatchlistFile(): Promise<Watchlist | null> {
  const window = mainWindow();
  const options: Electron.OpenDialogOptions = {
    properties: ["openFile"],
    filters: [
      {
        name: WATCHLIST_FILE_FILTER.name,
        extensions: [WATCHLIST_FILE_FILTER.extension],
      },
    ],
  };
  const { canceled, filePaths } = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  const [path] = filePaths;
  return canceled || !path ? null : openWatchlistPath(path);
}
