import "@renderer/styles/map.css";
import { useMemo, useState } from "react";
import { MapPinned, Plus, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Store, StoreOccupancy } from "@shared/types";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { SelectField } from "@renderer/components/common/SelectField";
import { FILL_STEPS, fillColor } from "@renderer/lib/fillScale";
import { isoDate, num, percent } from "@renderer/lib/format";
import { needsLotCheck } from "@renderer/lib/lotCheck";
import { useOccupancy, withoutFill } from "@renderer/lib/useOccupancy";
import { cn } from "@renderer/lib/utils";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { aerialLayer, STREETS } from "./baseLayers";
import { toLatLngs } from "./geometry";
import { MapContainer, Polygon, useMapView } from "./leaflet-react";
import {
  BaseTiles,
  FitBounds,
  MapResizer,
  ZoomControl,
  type Bounds,
} from "./mapControls";
import { StoreMarkers } from "./StoreMarkers";

const ALL = "*";
/** Rows of the list drawn at once. */
const PAGE = 200;
/** Lot outlines are drawn from this zoom on. */
const OUTLINE_ZOOM = 15;

/** Outlines of the lots in view, once the map is close enough. */
function Outlines({
  stores,
}: Readonly<{ stores: readonly Store[] }>): React.JSX.Element | null {
  const view = useMapView();
  if (view.zoom < OUTLINE_ZOOM) return null;
  return (
    <>
      {stores
        .filter((s) => s.lot && view.bounds.contains([s.lat, s.lon]))
        .map((s) => (
          <Polygon
            key={s.id}
            positions={toLatLngs(s.lot!.polygon)}
            interactive={false}
            pathOptions={{ color: "#fcca21", weight: 2, fillOpacity: 0.08 }}
          />
        ))}
    </>
  );
}

/** The chosen store: its figures and the way into its details. */
function StoreCard({
  store,
  occupancy,
  onClose,
}: Readonly<{
  store: Store;
  occupancy: StoreOccupancy | undefined;
  onClose: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const openStore = useViewStore((s) => s.openStore);
  const latest = occupancy?.latest;
  return (
    <section
      aria-label={store.name}
      className="absolute bottom-8 left-3 z-[1000] w-80 space-y-2 rounded-lg border bg-card p-3 text-sm shadow-lg"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{store.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {[store.chain, store.address].filter(Boolean).join(" · ")}
          </p>
        </div>
        <HintButton
          variant="ghost"
          size="icon-xs"
          aria-label={t("common.close")}
          onClick={onClose}
        >
          <X />
        </HintButton>
      </div>
      <dl className="tabular grid grid-cols-2 gap-2">
        <div>
          <dt className="text-xs text-muted-foreground">
            {t("store.latestFill")}
          </dt>
          <dd className="font-medium">{percent(latest?.fill)}</dd>
          <dd className="text-xs text-muted-foreground">
            {latest ? isoDate(latest.capturedAt) : withoutFill(t, occupancy)}
          </dd>
          {latest && occupancy?.leftOut && (
            <dd className="text-xs text-muted-foreground">
              {t("store.notInFigures", {
                reason: t(`exclusion.${occupancy.leftOut}`),
              })}
            </dd>
          )}
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">
            {t("store.capacity")}
          </dt>
          <dd className="font-medium">
            {occupancy?.capacity
              ? t("store.spaces", { value: num(occupancy.capacity) })
              : t("store.noOutline")}
          </dd>
          <dd className="text-xs text-muted-foreground">
            {t("store.imagesCounted", { value: num(occupancy?.counted ?? 0) })}
          </dd>
        </div>
      </dl>
      <div className="flex gap-2">
        <Button
          size="sm"
          className="flex-1"
          onClick={() => openStore(store.id)}
        >
          {t("store.details")}
        </Button>
        {store.source !== "synthetic" && needsLotCheck(store) && (
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            onClick={() => openStore(store.id, "lot")}
          >
            {t("store.checkOutline")}
          </Button>
        )}
      </div>
    </section>
  );
}

/** `beside`: a store card is open and needs the room on a small map. */
function Legend({ beside }: Readonly<{ beside: boolean }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        "absolute right-3 bottom-8 z-[1000] rounded-lg border bg-card px-3 py-2 text-xs shadow-lg",
        beside && "hidden @2xl:block",
      )}
    >
      <p className="mb-1.5 font-medium">{t("map.legend")}</p>
      <ul className="space-y-1">
        {FILL_STEPS.map((step, index) => {
          const next = FILL_STEPS[index + 1];
          return (
            <li key={step.from} className="flex items-center gap-2">
              <span
                className="size-3 rounded-full border"
                style={{ background: step.color }}
              />
              {next
                ? t("map.legendRange", {
                    from: num(step.from),
                    to: percent(next.from),
                  })
                : t("map.legendOver", { from: percent(step.from) })}
            </li>
          );
        })}
        <li className="flex items-center gap-2">
          <span className="size-3 rounded-full border-2 border-muted-foreground bg-card" />
          {t("map.noFill")}
        </li>
      </ul>
    </div>
  );
}

/** Where the stores are and how full their lots were in the latest image. */
export function MapPage(): React.JSX.Element {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active)!;
  const settings = useSettingsStore((s) => s.settings);
  const { selectedStoreId, set, openStore } = useViewStore();
  const { byStore } = useOccupancy();
  const [query, setQuery] = useState("");
  const [chain, setChain] = useState(ALL);
  const [base, setBase] = useState<"streets" | "aerial">("streets");
  const [shown, setShown] = useState(PAGE);

  const chains = useMemo(
    () =>
      [...new Set(watchlist.stores.map((s) => s.chain))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [watchlist.stores],
  );
  const stores = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return watchlist.stores.filter((s) => {
      if (chain !== ALL && s.chain !== chain) return false;
      const text = [s.name, s.chain, s.banner, s.ticker, s.address, s.state]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [watchlist.stores, query, chain]);
  const selected = watchlist.stores.find((s) => s.id === selectedStoreId);

  // Fit once per watchlist and chain; typing in the search moves nothing.
  const everything = useMemo((): Bounds | null => {
    const of = watchlist.stores.filter(
      (s) => chain === ALL || s.chain === chain,
    );
    if (of.length === 0) return null;
    const lats = of.map((s) => s.lat);
    const lons = of.map((s) => s.lon);
    const span = (values: number[]): [number, number] =>
      values.reduce(
        ([low, high], v) => [Math.min(low, v), Math.max(high, v)],
        [Infinity, -Infinity],
      );
    const [south, north] = span(lats);
    const [west, east] = span(lons);
    return [
      [south, west],
      [north, east],
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a changed store must not move the map
  }, [watchlist.id, watchlist.stores.length, chain]);
  const focus = useMemo(
    (): Bounds | null =>
      selected
        ? [
            [selected.lat - 0.0015, selected.lon - 0.002],
            [selected.lat + 0.0015, selected.lon + 0.002],
          ]
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
    [selectedStoreId],
  );

  const layer = watchlist.synthetic
    ? null
    : base === "streets"
      ? STREETS
      : aerialLayer(settings);

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-72 shrink-0 flex-col border-r">
        <div className="space-y-2 border-b p-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              className="h-8 pl-8"
              value={query}
              aria-label={t("map.search")}
              placeholder={t("map.search")}
              onChange={(event) => {
                setQuery(event.target.value);
                setShown(PAGE);
              }}
            />
          </div>
          <SelectField
            label={t("table.chain")}
            className="w-full"
            value={chain}
            onChange={(value) => {
              setChain(value);
              setShown(PAGE);
            }}
            options={[
              { value: ALL, label: t("filter.allChains") },
              ...chains.map((name) => ({ value: name, label: name })),
            ]}
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span role="status">
              {t("watchlist.stores", {
                count: stores.length,
                formatted: num(stores.length),
              })}
            </span>
            {!watchlist.synthetic && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => set({ addStores: "chains" })}
              >
                <Plus />
                {t("start.addStores")}
              </Button>
            )}
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {stores.slice(0, shown).map((store) => {
            const latest = byStore.get(store.id)?.latest;
            const color = fillColor(latest?.fill);
            return (
              <li key={store.id}>
                <button
                  type="button"
                  aria-current={store.id === selectedStoreId || undefined}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    store.id === selectedStoreId && "bg-accent",
                  )}
                  onClick={() =>
                    store.id === selectedStoreId
                      ? openStore(store.id)
                      : set({ selectedStoreId: store.id })
                  }
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-3 shrink-0 rounded-full border",
                      !color && "border-2 border-muted-foreground",
                    )}
                    style={{ background: color ?? undefined }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{store.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[store.chain, store.state].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="tabular text-xs">
                    {percent(latest?.fill)}
                  </span>
                </button>
              </li>
            );
          })}
          {stores.length > shown && (
            <li className="p-2">
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => setShown(shown + PAGE)}
              >
                {t("common.showMore", { count: stores.length - shown })}
              </Button>
            </li>
          )}
          {stores.length === 0 && (
            <li className="p-4 text-center text-sm text-muted-foreground">
              {t("common.noResults")}
            </li>
          )}
        </ul>
      </aside>
      <section
        aria-label={t("nav.map")}
        // An own stacking context: Leaflet's layers stay below dialogs.
        className="@container relative isolate min-w-0 flex-1"
      >
        <MapContainer
          className="h-full w-full"
          center={[39.5, -96]}
          zoom={4}
          minZoom={3}
          maxZoom={20}
          zoomControl={false}
        >
          <MapResizer />
          <BaseTiles layer={layer} />
          <FitBounds bounds={focus ?? everything} maxZoom={17} />
          <StoreMarkers
            stores={stores}
            occupancy={byStore}
            selectedId={selectedStoreId}
            onSelect={(id) => set({ selectedStoreId: id })}
            onOpen={openStore}
          />
          <Outlines stores={stores} />
          <ZoomControl />
        </MapContainer>
        {watchlist.synthetic ? (
          <Badge
            variant="secondary"
            className="absolute top-3 right-3 z-[1000] gap-1 shadow"
          >
            <MapPinned className="size-3.5" />
            {t("map.fictional")}
          </Badge>
        ) : (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={base}
            aria-label={t("map.base")}
            className="absolute top-3 right-3 z-[1000] rounded-md bg-card shadow-lg"
            onValueChange={(value) => {
              if (value === "streets" || value === "aerial") setBase(value);
            }}
          >
            <ToggleGroupItem value="streets" className="px-3">
              {t("map.streets")}
            </ToggleGroupItem>
            <ToggleGroupItem value="aerial" className="px-3">
              {t("map.aerial")}
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        {selected && (
          <StoreCard
            store={selected}
            occupancy={byStore.get(selected.id)}
            onClose={() => set({ selectedStoreId: null })}
          />
        )}
        <Legend beside={selected != null} />
      </section>
    </div>
  );
}
