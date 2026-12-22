import { useEffect, useEffectEvent, useRef } from "react";
import L from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import { useTranslation } from "react-i18next";
import type { Store, StoreOccupancy } from "@shared/types";
import { fillColor } from "@renderer/lib/fillScale";
import { isoDate, percent } from "@renderer/lib/format";
import { withoutFill } from "@renderer/lib/useOccupancy";
import { escapeHtml } from "./baseLayers";
import { useMap } from "./leaflet-react";

const SIZE = 22;

function markerIcon(fill: number | null): L.DivIcon {
  const color = fillColor(fill);
  return L.divIcon({
    className: "",
    iconSize: [SIZE, SIZE],
    html: `<div class="store-marker"${color ? ` style="--marker-color:${color}"` : " data-empty"}></div>`,
  });
}

function clusterIcon(count: number): L.DivIcon {
  const size = count < 10 ? 30 : count < 100 ? 34 : count < 1_000 ? 40 : 46;
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    html: `<div class="store-cluster" style="width:${size}px;height:${size}px">${count}</div>`,
  });
}

interface Entry {
  marker: L.Marker;
  signature: string;
}

/**
 * One marker per store, grouped where they lie close. Filled with the
 * colour of the latest fill, hollow without one. Only markers that changed
 * are replaced.
 */
export function StoreMarkers({
  stores,
  occupancy,
  onSelect,
}: Readonly<{
  stores: readonly Store[];
  occupancy: ReadonlyMap<string, StoreOccupancy>;
  onSelect: (id: string) => void;
}>): null {
  const map = useMap();
  const { t } = useTranslation();
  const group = useRef<MarkerClusterGroup | null>(null);
  const entries = useRef(new Map<string, Entry>());
  const select = useEffectEvent(onSelect);

  useEffect(() => {
    const cluster = new MarkerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 50,
      showCoverageOnHover: false,
      iconCreateFunction: (c) => clusterIcon(c.getChildCount()),
      clusterLabel: (c) =>
        t("watchlist.stores", {
          count: c.getChildCount(),
          formatted: String(c.getChildCount()),
        }),
    });
    map.addLayer(cluster);
    group.current = cluster;
    return () => {
      cluster.remove();
      entries.current = new Map();
    };
  }, [map, t]);

  useEffect(() => {
    if (!group.current) return;
    const stale: L.Marker[] = [];
    const added: L.Marker[] = [];
    const drop = (id: string, entry: Entry): void => {
      stale.push(entry.marker);
      entries.current.delete(id);
    };
    const seen = new Set<string>();
    for (const store of stores) {
      seen.add(store.id);
      const figures = occupancy.get(store.id);
      const latest = figures?.latest ?? null;
      const signature = [
        store.name,
        store.chain,
        store.lat,
        store.lon,
        latest?.fill,
        latest?.capturedAt,
        figures?.counted,
        figures?.leftOut,
      ].join("|");
      const held = entries.current.get(store.id);
      if (held?.signature === signature) continue;
      if (held) drop(store.id, held);
      const ownFill = latest
        ? t("map.fillOn", {
            fill: percent(latest.fill),
            date: isoDate(latest.capturedAt),
          })
        : withoutFill(t, figures);
      const fill =
        latest && figures?.leftOut
          ? t("map.notInFigures", { fill: ownFill })
          : ownFill;
      const marker = L.marker([store.lat, store.lon], {
        icon: markerIcon(latest?.fill ?? null),
        riseOnHover: true,
      });
      // Leaflet makes the icon a button but gives it no name.
      marker.on("add", () =>
        marker
          .getElement()
          ?.setAttribute("aria-label", `${store.name}, ${fill}`),
      );
      marker.bindTooltip(
        `<strong>${escapeHtml(store.name)}</strong><br>${escapeHtml(store.chain)}<br>${escapeHtml(fill)}`,
        { direction: "top", offset: [0, -SIZE / 2] },
      );
      marker.on("click", () => select(store.id));
      added.push(marker);
      entries.current.set(store.id, { marker, signature });
    }
    for (const [id, entry] of entries.current) {
      if (!seen.has(id)) drop(id, entry);
    }
    if (stale.length > 0) group.current.removeLayers(stale);
    if (added.length > 0) group.current.addLayers(added);
  }, [stores, occupancy, t, map]);

  return null;
}
