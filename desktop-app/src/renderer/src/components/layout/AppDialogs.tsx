import { lazy, Suspense } from "react";
import { ProxyAuthDialog } from "@renderer/components/layout/ProxyAuthDialog";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/**
 * The assistant and every dialog that opens from more than one page. Each is
 * loaded when it is first opened, so maps, charts and the file import stay
 * out of the start-up script.
 */
const ChatPanel = lazy(async () => ({
  default: (await import("@renderer/components/chat/ChatPanel")).ChatPanel,
}));
const CommandPalette = lazy(async () => ({
  default: (await import("@renderer/components/command/CommandPalette"))
    .CommandPalette,
}));
const AddStoresDialog = lazy(async () => ({
  default: (await import("@renderer/components/stores/AddStoresDialog"))
    .AddStoresDialog,
}));
const ChainsDialog = lazy(async () => ({
  default: (await import("@renderer/components/stores/ChainsDialog"))
    .ChainsDialog,
}));
const MergedStoresDialog = lazy(async () => ({
  default: (await import("@renderer/components/stores/MergedStoresDialog"))
    .MergedStoresDialog,
}));
const StoreDialog = lazy(async () => ({
  default: (await import("@renderer/components/stores/StoreDialog"))
    .StoreDialog,
}));
const QuarterDialog = lazy(async () => ({
  default: (await import("@renderer/components/prices/QuarterDialog"))
    .QuarterDialog,
}));
const PriceImportDialog = lazy(async () => ({
  default: (await import("@renderer/components/prices/PriceImportDialog"))
    .PriceImportDialog,
}));
const PriceJumpsDialog = lazy(async () => ({
  default: (await import("@renderer/components/prices/PriceJumpsDialog"))
    .PriceJumpsDialog,
}));
const ExportDialog = lazy(async () => ({
  default: (await import("@renderer/components/prices/ExportDialog"))
    .ExportDialog,
}));
const ModelInstallWizard = lazy(async () => ({
  default: (await import("@renderer/components/model/ModelInstallWizard"))
    .ModelInstallWizard,
}));

export function AppDialogs(): React.JSX.Element {
  const view = useViewStore();
  const watchlist = useWatchlistStore((s) => s.active);
  const store = watchlist?.stores.find((s) => s.id === view.store?.id);
  return (
    <>
      <ProxyAuthDialog />
      <Suspense fallback={null}>
        {view.chatOpen && <ChatPanel />}
        {view.paletteOpen && <CommandPalette />}
        {view.addStores && <AddStoresDialog tab={view.addStores} />}
        {view.chains && watchlist && <ChainsDialog />}
        {view.merged && <MergedStoresDialog {...view.merged} />}
        {view.quarter && watchlist && (
          <QuarterDialog
            ticker={view.quarter.ticker}
            periodEnd={view.quarter.periodEnd}
          />
        )}
        {/* After the quarter: a store opened from it lies on top. */}
        {store && view.store && (
          <StoreDialog
            key={store.id}
            store={store}
            tab={view.store.tab}
            aim={view.store.aim}
          />
        )}
        {view.priceImport && <PriceImportDialog {...view.priceImport} />}
        {view.priceJumps && <PriceJumpsDialog {...view.priceJumps} />}
        {view.exportOpen && watchlist && <ExportDialog />}
        {view.modelWizardOpen && <ModelInstallWizard />}
      </Suspense>
    </>
  );
}
