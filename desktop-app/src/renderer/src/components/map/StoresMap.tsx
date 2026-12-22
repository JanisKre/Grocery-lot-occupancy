import "@renderer/styles/map.css";
import { useMemo, useState } from "react";
import { MapPinned } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Store, StoreOccupancy } from "@shared/types";
import { Badge } from "@renderer/components/ui/badge";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { FILL_STEPS } from "@renderer/lib/fillScale";
import { num, percent } from "@renderer/lib/format";
import { useSettingsStore } from "@renderer/store/settingsStore";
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

/** What the colours of the markers mean. */
function Legend(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="absolute right-3 bottom-8 z-[1000] rounded-lg border bg-card px-3 py-2 text-xs shadow-lg">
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

/** The smallest box around the stores; null without any. */
function boundsOfStores(stores: readonly Store[]): Bounds | null {
  if (stores.length === 0) return null;
  let [south, west, north, east] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { lat, lon } of stores) {
    [south, north] = [Math.min(south, lat), Math.max(north, lat)];
    [west, east] = [Math.min(west, lon), Math.max(east, lon)];
  }
  return [
    [south, west],
    [north, east],
  ];
}

/**
 * Where the stores are and how full their lots were in the latest image. A
 * click on a store leaves the overview for its own lot.
 */
export function StoresMap({
  stores,
  byStore,
  place,
  synthetic,
  onSelect,
}: Readonly<{
  stores: readonly Store[];
  byStore: ReadonlyMap<string, StoreOccupancy>;
  /** Names what is shown; only a new name moves the map. */
  place: string;
  synthetic: boolean;
  onSelect: (id: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const [base, setBase] = useState<"streets" | "aerial">("streets");
  // Typing in the search and a changed store must not move the map.
  const everything = useMemo(
    () => boundsOfStores(stores),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
    [place],
  );
  const layer = synthetic
    ? null
    : base === "streets"
      ? STREETS
      : aerialLayer(settings);

  return (
    <section
      aria-label={t("stores.map")}
      // An own stacking context: Leaflet's layers stay below dialogs.
      className="relative isolate h-full min-w-0"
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
        <FitBounds bounds={everything} maxZoom={17} />
        <StoreMarkers stores={stores} occupancy={byStore} onSelect={onSelect} />
        <Outlines stores={stores} />
        <ZoomControl />
      </MapContainer>
      {synthetic ? (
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
      <Legend />
    </section>
  );
}
