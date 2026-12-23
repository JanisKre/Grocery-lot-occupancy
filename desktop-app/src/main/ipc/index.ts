import { setMainWindowProvider, type MainWindowProvider } from "./handle";
import { registerAnalysisHandlers } from "./handlers/analysis";
import { registerAppHandlers } from "./handlers/app";
import { registerAssistantHandlers } from "./handlers/assistant";
import { registerExportHandlers } from "./handlers/export";
import { registerFindingHandlers } from "./handlers/finding";
import { registerImageHandlers } from "./handlers/images";
import { registerOutcomeHandlers } from "./handlers/outcomes";
import { registerSettingsHandlers } from "./handlers/settings";
import { registerStreamHandlers } from "./handlers/streams";
import { registerWatchlistHandlers } from "./handlers/watchlists";

export { checkIpcResponse } from "./handle";

/**
 * Registers all IPC handlers. A new channel goes into the module of its
 * domain in `./handlers/`, through `handle()` (`./handle.ts`), which checks
 * the sender and validates the request before any service code runs.
 */
export function registerIpcHandlers(getMainWindow: MainWindowProvider): void {
  setMainWindowProvider(getMainWindow);
  registerWatchlistHandlers();
  registerFindingHandlers();
  registerImageHandlers();
  registerAnalysisHandlers();
  registerOutcomeHandlers();
  registerExportHandlers();
  registerAssistantHandlers();
  registerSettingsHandlers();
  registerAppHandlers();
  registerStreamHandlers();
}
