import { useEffect, useRef } from "react";
import L from "leaflet";
import { Minus, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { HintButton } from "@renderer/components/ui/hint-button";
import {
  MAP_MAX_ZOOM,
  TILE_TEMPLATE_OPTIONS,
  type BaseLayer,
} from "./baseLayers";
import { TileLayer, useMap } from "./leaflet-react";

/** Follows the size of its container; without it a panel leaves grey areas. */
export function MapResizer(): null {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

export type Bounds = [[number, number], [number, number]];

/** Fits the map to `bounds` whenever a new object comes in. */
export function FitBounds({
  bounds,
  maxZoom = 19,
}: Readonly<{ bounds: Bounds | null; maxZoom?: number }>): null {
  const map = useMap();
  useEffect(() => {
    if (bounds) map.fitBounds(bounds, { padding: [32, 32], maxZoom });
  }, [map, bounds, maxZoom]);
  return null;
}

/** The tiles; a new source replaces the old one once it is drawn. */
export function BaseTiles({
  layer,
  onBusy,
}: Readonly<{
  layer: BaseLayer | null;
  /** Tiles are on their way, or all of them are there. */
  onBusy?: (busy: boolean) => void;
}>): React.JSX.Element | null {
  if (!layer) return null;
  return (
    <TileLayer
      // The native zoom is an option of its creation.
      key={layer.maxNativeZoom}
      url={layer.url}
      attribution={layer.attribution}
      maxZoom={MAP_MAX_ZOOM}
      maxNativeZoom={layer.maxNativeZoom}
      ancestorFallback
      eventHandlers={{
        loading: () => onBusy?.(true),
        load: () => onBusy?.(false),
      }}
      {...TILE_TEMPLATE_OPTIONS}
    />
  );
}

/** Zoom buttons in the app's own look, on the map's upper left. */
export function ZoomControl(): React.JSX.Element {
  const { t } = useTranslation();
  const map = useMap();
  const ref = useRef<HTMLDivElement>(null);
  // They lie inside the map: a click must not reach the ground underneath.
  useEffect(() => {
    if (ref.current) L.DomEvent.disableClickPropagation(ref.current);
  }, []);
  return (
    <div
      ref={ref}
      className="absolute top-3 left-3 z-[1000] flex flex-col overflow-hidden rounded-md border bg-card shadow-lg"
    >
      <HintButton
        variant="ghost"
        size="icon-sm"
        side="right"
        className="rounded-none"
        onClick={() => map.zoomIn()}
        aria-label={t("map.zoomIn")}
      >
        <Plus />
      </HintButton>
      <div className="h-px bg-border" />
      <HintButton
        variant="ghost"
        size="icon-sm"
        side="right"
        className="rounded-none"
        onClick={() => map.zoomOut()}
        aria-label={t("map.zoomOut")}
      >
        <Minus />
      </HintButton>
    </div>
  );
}
