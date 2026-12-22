import "@renderer/styles/map.css";
// Leaflet first: Geoman extends the global `L` it sets.
import L from "leaflet";
import "@geoman-io/leaflet-geoman-free";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LotCandidate } from "@shared/ipc-schema/lots";
import { keptAtIndex, sweepIndex } from "@shared/threshold-sweep";
import type { SceneBoxes } from "@shared/image-series";
import type { BoundaryGeometry, Store } from "@shared/types";
import type { BaseLayer } from "@renderer/components/map/baseLayers";
import {
  boundsOf,
  readPolygon,
  toLatLngs,
} from "@renderer/components/map/geometry";
import {
  CircleMarker,
  MapContainer,
  Polygon,
  useMap,
} from "@renderer/components/map/leaflet-react";
import {
  BaseTiles,
  FitBounds,
  MapResizer,
  ZoomControl,
  type Bounds,
} from "@renderer/components/map/mapControls";

/** The yellow of lot markings: stands out on asphalt in every image. */
const LOT_COLOR = "#fcca21";
const VEHICLE_COLOR = "#22e0d0";
/** Longer than the rest of a double click takes. */
const DOUBLE_CLICK_MS = 500;
/** Metres around a store without an outline that are shown. */
const AROUND_DEG = 0.0012;

export type LotTool = "view" | "edit" | "draw" | "pick";

/** Geoman's tooltips follow the interface language. */
function GeomanLanguage(): null {
  const { i18n } = useTranslation();
  const map = useMap();
  const language = i18n.language.slice(0, 2);
  useEffect(() => {
    map.pm.setLang(language === "de" || language === "fr" ? language : "en");
  }, [map, language]);
  return null;
}

/** Draws a new outline; every finished polygon is handed over and removed. */
function DrawTool({
  onDrawn,
}: Readonly<{ onDrawn: (geometry: BoundaryGeometry) => void }>): null {
  const map = useMap();
  const drawn = useEffectEvent((layer: L.Layer) => {
    const geometry = readPolygon(layer);
    layer.remove();
    if (geometry) onDrawn(geometry);
  });
  const zoomBack = useRef<number>(undefined);
  useEffect(() => {
    const onCreate = (event: { layer: L.Layer }): void => drawn(event.layer);
    map.on("pm:create", onCreate);
    // Geoman turns the zoom back on before the double click that ends the
    // outline has reached the map, so it stays off a little longer.
    window.clearTimeout(zoomBack.current);
    map.doubleClickZoom.disable();
    map.pm.enableDraw("Polygon", {
      allowSelfIntersection: false,
      finishOn: "dblclick",
      pathOptions: { color: LOT_COLOR },
    });
    // The corner that follows the pointer: no button for the keyboard.
    const pointer = map.getPane("markerPane")?.querySelector(".cursor-marker");
    pointer?.removeAttribute("role");
    pointer?.removeAttribute("tabindex");
    pointer?.setAttribute("aria-hidden", "true");
    return () => {
      map.off("pm:create", onCreate);
      map.pm.disableDraw();
      zoomBack.current = window.setTimeout(
        () => map.doubleClickZoom.enable(),
        DOUBLE_CLICK_MS,
      );
    };
  }, [map]);
  return null;
}

/**
 * The outline with a handle at every corner. Handles are focusable markers
 * without a name of their own, so each gets one for screen readers.
 */
function EditableOutline({
  geometry,
  onChange,
}: Readonly<{
  geometry: BoundaryGeometry;
  onChange: (geometry: BoundaryGeometry) => void;
}>): null {
  const map = useMap();
  const { t } = useTranslation();
  // Read once: the layer is the draft while it is edited.
  const [initial] = useState(geometry);
  const changed = useEffectEvent((layer: L.Layer) => {
    const next = readPolygon(layer);
    if (next) onChange(next);
  });
  useEffect(() => {
    const label = (layer: L.Layer): void => {
      const element = layer instanceof L.Marker && layer.getElement();
      if (!element) return;
      const middle = element.classList.contains("marker-icon-middle");
      element.setAttribute(
        "aria-label",
        t(middle ? "lot.addCorner" : "lot.corner"),
      );
    };
    const onAdd = (event: L.LayerEvent): void =>
      queueMicrotask(() => label(event.layer));
    map.on("layeradd", onAdd);
    const polygon = L.polygon(toLatLngs(initial), {
      color: LOT_COLOR,
      weight: 2,
      fillOpacity: 0.12,
    }).addTo(map);
    polygon.on("pm:edit", () => changed(polygon));
    polygon.pm.enable({ allowSelfIntersection: false });
    map.eachLayer(label);
    return () => {
      map.off("layeradd", onAdd);
      polygon.pm.disable();
      polygon.remove();
    };
  }, [map, initial, t]);
  return null;
}

/**
 * One store's lot from above: the image a count was made on (or today's),
 * the outline, and the vehicles counted at the study's threshold. Vehicles
 * outside of the outline or on a roof are not drawn: they are not counted.
 */
export function LotMap({
  store,
  outline,
  layer,
  boxes,
  tool,
  candidates = [],
  picked,
  onPick,
  onOutline,
}: Readonly<{
  store: Store;
  /** The outline to show: today's, an earlier one, or the draft. */
  outline: BoundaryGeometry | null;
  layer: BaseLayer | null;
  boxes: SceneBoxes | null;
  tool: LotTool;
  candidates?: readonly LotCandidate[];
  picked?: ReadonlySet<string>;
  onPick?: (osm: string) => void;
  onOutline?: (geometry: BoundaryGeometry) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  // The view stays while images change; it is set by the place alone.
  const [home] = useState((): Bounds =>
    outline
      ? boundsOf([outline])
      : [
          [store.lat - AROUND_DEG, store.lon - AROUND_DEG],
          [store.lat + AROUND_DEG, store.lon + AROUND_DEG],
        ],
  );
  const candidateBounds = useMemo(
    () =>
      tool === "pick" && candidates.length > 0
        ? boundsOf(candidates.slice(0, 12).map((c) => c.polygon))
        : null,
    [tool, candidates],
  );
  const vehicles = useMemo(() => {
    if (!boxes || tool !== "view") return [];
    const index = sweepIndex(boxes.thresholds, boxes.threshold);
    return boxes.boxes.filter((box) => keptAtIndex(box.kept, index));
  }, [boxes, tool]);

  return (
    <section
      aria-label={t("lot.mapLabel", { name: store.name })}
      className="relative isolate h-full w-full overflow-hidden bg-muted"
    >
      <MapContainer
        className="h-full w-full"
        center={[store.lat, store.lon]}
        zoom={18}
        minZoom={13}
        maxZoom={21}
        zoomControl={false}
      >
        <GeomanLanguage />
        <MapResizer />
        <BaseTiles layer={layer} />
        <FitBounds bounds={candidateBounds ?? home} maxZoom={20} />
        <ZoomControl />
        {outline && tool !== "edit" && tool !== "pick" && (
          <Polygon
            positions={toLatLngs(outline)}
            interactive={false}
            pathOptions={{
              color: LOT_COLOR,
              weight: 2,
              fillOpacity: tool === "draw" ? 0.05 : 0.08,
            }}
          />
        )}
        {outline && tool === "edit" && onOutline && (
          <EditableOutline geometry={outline} onChange={onOutline} />
        )}
        {tool === "draw" && onOutline && <DrawTool onDrawn={onOutline} />}
        {tool === "pick" &&
          candidates.map((candidate) => {
            const on = picked?.has(candidate.osm) ?? false;
            return (
              <Polygon
                key={candidate.osm}
                positions={toLatLngs(candidate.polygon)}
                pathOptions={{
                  color: on ? LOT_COLOR : "#ffffff",
                  weight: on ? 3 : 2,
                  dashArray: on ? undefined : "4 4",
                  fillOpacity: on ? 0.25 : 0.08,
                }}
                eventHandlers={{ click: () => onPick?.(candidate.osm) }}
              />
            );
          })}
        {vehicles.map((box, index) =>
          box.corners ? (
            <Polygon
              key={index}
              positions={box.corners.map(([lon, lat]) => [lat, lon])}
              interactive={false}
              pathOptions={{
                color: VEHICLE_COLOR,
                weight: 1.5,
                fillOpacity: 0.25,
              }}
            />
          ) : (
            box.lat != null &&
            box.lon != null && (
              <CircleMarker
                key={index}
                center={[box.lat, box.lon]}
                radius={3}
                interactive={false}
                pathOptions={{
                  color: "#0b2b2a",
                  weight: 1,
                  fillColor: VEHICLE_COLOR,
                  fillOpacity: 1,
                }}
              />
            )
          ),
        )}
      </MapContainer>
      {!layer && (
        <p className="absolute top-3 right-3 z-[1000] rounded-md border bg-card px-2 py-1 text-xs shadow">
          {t("lot.noImage")}
        </p>
      )}
    </section>
  );
}
