import type L from "leaflet";
import {
  geometryBbox,
  polygonParts,
  type LonLat,
} from "@shared/boundary-geometry-utils";
import type { BoundaryGeometry } from "@shared/types";
import type { Bounds } from "./mapControls";

/** GeoJSON [lon, lat] rings as Leaflet's nested [lat, lon] arrays. */
export function toLatLngs(
  geometry: BoundaryGeometry,
): Array<Array<Array<[number, number]>>> {
  return polygonParts(geometry).map((part) =>
    part.map((ring) => ring.map(([lon, lat]) => [lat, lon])),
  );
}

export function boundsOf(geometries: readonly BoundaryGeometry[]): Bounds {
  const boxes = geometries.map((g) => geometryBbox(g));
  return [
    [Math.min(...boxes.map((b) => b[1])), Math.min(...boxes.map((b) => b[0]))],
    [Math.max(...boxes.map((b) => b[3])), Math.max(...boxes.map((b) => b[2]))],
  ];
}

/** Several areas as one outline; parts stay as they are. */
export function joinAreas(
  geometries: readonly BoundaryGeometry[],
): BoundaryGeometry | null {
  const parts = geometries.flatMap((g) => polygonParts(g));
  if (parts.length === 0) return null;
  return parts.length === 1
    ? { type: "Polygon", coordinates: parts[0] }
    : { type: "MultiPolygon", coordinates: parts };
}

function isPoint(value: unknown): value is L.LatLng {
  return typeof (value as L.LatLng | null)?.lat === "number";
}

function readRing(value: unknown): LonLat[] | null {
  if (!Array.isArray(value) || value.length < 3 || !value.every(isPoint))
    return null;
  const ring = value.map((p): LonLat => [p.lng, p.lat]);
  const [first, last] = [ring[0], ring[ring.length - 1]];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
  return ring;
}

function readPart(value: unknown): LonLat[][] | null {
  if (!Array.isArray(value)) return null;
  const rings = value.map(readRing);
  return rings.length > 0 && rings.every((r) => r != null)
    ? (rings as LonLat[][])
    : null;
}

/** Reads a Leaflet polygon back, holes and several parts included. */
export function readPolygon(layer: L.Layer): BoundaryGeometry | null {
  const latLngs: unknown = (layer as L.Polygon).getLatLngs?.();
  if (!Array.isArray(latLngs)) return null;
  const single = readPart(latLngs);
  if (single) return { type: "Polygon", coordinates: single };
  const parts = latLngs.map(readPart);
  if (parts.length === 0 || parts.some((p) => p == null)) return null;
  return parts.length === 1
    ? { type: "Polygon", coordinates: parts[0]! }
    : { type: "MultiPolygon", coordinates: parts as LonLat[][][] };
}
