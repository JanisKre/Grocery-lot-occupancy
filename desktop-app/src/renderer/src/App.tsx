import { lazy, Suspense, useEffect } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AppShell } from "@renderer/components/layout/AppShell";
import { StartScreen } from "@renderer/components/common/StartScreen";
import { UpdateNotifier } from "@renderer/components/settings/UpdateNotifier";
import { Toaster } from "@renderer/components/ui/sonner";
import { TooltipProvider } from "@renderer/components/ui/tooltip";
import { notify } from "@renderer/lib/notify";
import { followOpenedWatchlists } from "@renderer/lib/openedWatchlists";
import { useJobStore } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

// Each page is its own chunk: Leaflet loads with the map, the charts with
// the pages that draw them.
const MapPage = lazy(async () => ({
  default: (await import("@renderer/components/map/MapPage")).MapPage,
}));
const OccupancyPage = lazy(async () => ({
  default: (await import("@renderer/components/occupancy/OccupancyPage"))
    .OccupancyPage,
}));
const SharePricePage = lazy(async () => ({
  default: (await import("@renderer/components/prices/SharePricePage"))
    .SharePricePage,
}));
const SettingsPage = lazy(async () => ({
  default: (await import("@renderer/components/settings/SettingsPage"))
    .SettingsPage,
}));

/** A page about stores; without any it shows how to get some. */
function StorePage({
  children,
}: Readonly<{ children: React.ReactNode }>): React.JSX.Element | null {
  const loaded = useWatchlistStore((s) => s.list != null);
  const id = useWatchlistStore((s) => s.active?.id);
  const stores = useWatchlistStore((s) => s.active?.stores.length ?? 0);
  if (!loaded) return null;
  if (stores === 0) return <StartScreen />;
  // A fresh page per watchlist: figures of one never show under another.
  return (
    <Suspense key={id} fallback={null}>
      {children}
    </Suspense>
  );
}

export function App(): React.JSX.Element {
  const { t } = useTranslation();

  useEffect(() => {
    const settings = useSettingsStore.getState();
    void settings.load().catch((error: unknown) => notify.failed(error));
    void settings.checkModel();
    const ready = useWatchlistStore
      .getState()
      .init()
      .catch((error: unknown) => {
        useWatchlistStore.setState({ list: [] });
        notify.failed(error);
      });
    // A model copied into its folder by hand is noticed without a restart.
    const onFocus = (): void => void settings.checkModel();
    window.addEventListener("focus", onFocus);
    const stopFollowing = useJobStore.getState().follow();
    const stopOpened = followOpenedWatchlists(ready);
    return () => {
      window.removeEventListener("focus", onFocus);
      stopFollowing();
      stopOpened();
    };
  }, []);

  return (
    <TooltipProvider>
      <HashRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route
              index
              element={
                <StorePage>
                  <MapPage />
                </StorePage>
              }
            />
            <Route
              path="occupancy"
              element={
                <StorePage>
                  <OccupancyPage />
                </StorePage>
              }
            />
            <Route
              path="share-price"
              element={
                <StorePage>
                  <SharePricePage />
                </StorePage>
              }
            />
            <Route
              path="settings"
              element={
                <Suspense fallback={null}>
                  <SettingsPage />
                </Suspense>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        <UpdateNotifier />
        {/* Bottom left hides the least: primary actions sit on the right. */}
        <Toaster
          position="bottom-left"
          offset={{ bottom: 16, left: 16 }}
          closeLabel={t("common.close")}
        />
      </HashRouter>
    </TooltipProvider>
  );
}
