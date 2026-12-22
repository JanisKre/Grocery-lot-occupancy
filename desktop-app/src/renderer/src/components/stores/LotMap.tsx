import "@renderer/styles/map.css";
// Leaflet first: Geoman extends the global `L` it sets.
import L from "leaflet";
import "@geoman-io/leaflet-geoman-free";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { lotEstimated } from "@shared/analysis/admissibility";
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

/** Pixels a corner moves with an arrow key, and with Shift held. */
const STEP_PX = 2;
const LONG_STEP_PX = 20;
const ARROWS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Every corner of a polygon in the order it is drawn, holes last. */
function cornersOf(polygon: L.Polygon): L.LatLng[] {
  return (polygon.getLatLngs() as unknown[]).flat(3) as L.LatLng[];
}

/**
 * The outline with a handle at every corner. Handles are focusable markers
 * without a name or keys of their own: each gets a name for screen readers,
 * the arrow keys move it, Delete removes it and Enter adds one in between.
 */
export function EditableOutline({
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
    const polygon = L.polygon(toLatLngs(initial), {
      color: LOT_COLOR,
      weight: 2,
      fillOpacity: 0.12,
    }).addTo(map);
    const handles = (): L.Marker[] => {
      const found: L.Marker[] = [];
      map.eachLayer((layer) => {
        if (
          layer instanceof L.Marker &&
          layer.getElement()?.classList.contains("marker-icon")
        )
          found.push(layer);
      });
      return found;
    };
    const isMiddle = (handle: L.Marker): boolean =>
      handle.getElement()!.classList.contains("marker-icon-middle");
    const numberOf = (handle: L.Marker): number =>
      cornersOf(polygon).findIndex((c) => c.equals(handle.getLatLng(), 0)) + 1;
    const label = (): void => {
      for (const handle of handles())
        handle
          .getElement()!
          .setAttribute(
            "aria-label",
            isMiddle(handle)
              ? t("lot.addCorner")
              : t("lot.corner", { n: numberOf(handle) }),
          );
    };
    // Handles come one by one, with a new corner or after a reset.
    let due = false;
    const onAdd = (): void => {
      if (due) return;
      due = true;
      queueMicrotask(() => {
        due = false;
        label();
      });
    };
    const focusCorner = (n: number): void =>
      handles()
        .find((h) => !isMiddle(h) && numberOf(h) === n)
        ?.getElement()
        ?.focus();

    const onKey = (event: KeyboardEvent): void => {
      const handle = handles().find((h) => h.getElement() === event.target);
      if (!handle) return;
      if (isMiddle(handle)) {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        const at = handle.getLatLng();
        handle.fire("click");
        label();
        focusCorner(cornersOf(polygon).findIndex((c) => c.equals(at, 0)) + 1);
        return;
      }
      const arrow = ARROWS[event.key];
      const remove = event.key === "Delete" || event.key === "Backspace";
      if (!arrow && !remove) return;
      // Neither the map nor the images move along.
      event.preventDefault();
      event.stopPropagation();
      const n = numberOf(handle);
      // The events of a drag and of a right click: Geoman then moves or
      // removes the corner, refuses a crossing outline and reports the edit.
      if (arrow) {
        const step = event.shiftKey ? LONG_STEP_PX : STEP_PX;
        const at = map
          .project(handle.getLatLng())
          .add([arrow[0] * step, arrow[1] * step]);
        handle.fire("dragstart");
        handle.setLatLng(map.unproject(at));
        handle.fire("dragend");
      } else handle.fire("contextmenu");
      label();
      // A removed corner, or a refused move, takes its handle along.
      if (!handle.getElement()?.isConnected)
        focusCorner(Math.min(n, cornersOf(polygon).length));
    };

    map.on("layeradd", onAdd);
    polygon.on("pm:edit", () => {
      changed(polygon);
      label();
    });
    polygon.pm.enable({
      allowSelfIntersection: false,
      // Else a triangle less one corner is gone from the map for good.
      removeLayerBelowMinVertexCount: false,
    });
    label();
    const container = map.getContainer();
    container.addEventListener("keydown", onKey, true);
    return () => {
      container.removeEventListener("keydown", onKey, true);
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
  const [loading, setLoading] = useState(false);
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
        <BaseTiles layer={layer} onBusy={setLoading} />
        <FitBounds bounds={candidateBounds ?? home} maxZoom={20} />
        <ZoomControl />
        {outline && tool !== "edit" && tool !== "pick" && (
          <Polygon
            positions={toLatLngs(outline)}
            interactive={false}
            pathOptions={{
              color: LOT_COLOR,
              weight: 2,
              // An area nobody has confirmed does not look like a known lot.
              dashArray:
                lotEstimated(store) && outline === store.lot?.polygon
                  ? "8 6"
                  : undefined,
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
      {/* Until then the map is grey or still shows the image before. */}
      {loading && layer && (
        <p
          role="status"
          className="absolute top-3 left-1/2 z-[1000] flex -translate-x-1/2 items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs shadow"
        >
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          {t("map.imageLoading")}
        </p>
      )}
    </section>
  );
}
