import { metresPerDegreeLon, METRES_PER_DEGREE } from "@shared/geo";
import {
  geometryAreaSqm,
  polygonParts,
  type LonLat,
  type Ring,
} from "@shared/boundary-geometry-utils";
import type { BoundaryGeometry } from "@shared/types";

/** Planar geometry on lon/lat rings, in metres; exact enough at lot scale. */

type Point = [number, number];

function project(point: LonLat, origin: LonLat): Point {
  return [
    (point[0] - origin[0]) * metresPerDegreeLon(origin[1]),
    (point[1] - origin[1]) * METRES_PER_DEGREE,
  ];
}

function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length - 1; i++)
    sum += points[i][0] * points[i + 1][1] - points[i + 1][0] * points[i][1];
  return sum / 2;
}

/** Area of one closed ring without its holes. */
export function ringAreaSqm(ring: Ring): number {
  if (ring.length < 4) return 0;
  return Math.abs(signedArea(ring.map((p) => project(p, ring[0]))));
}

export function ringCentroid(ring: Ring): LonLat {
  const points = ring.map((p) => project(p, ring[0]));
  const area = signedArea(points);
  if (area === 0) return ring[0];
  let x = 0;
  let y = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const cross =
      points[i][0] * points[i + 1][1] - points[i + 1][0] * points[i][1];
    x += (points[i][0] + points[i + 1][0]) * cross;
    y += (points[i][1] + points[i + 1][1]) * cross;
  }
  return [
    ring[0][0] + x / (6 * area) / metresPerDegreeLon(ring[0][1]),
    ring[0][1] + y / (6 * area) / METRES_PER_DEGREE,
  ];
}

export function ringContains(ring: Ring, [lon, lat]: LonLat): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    )
      inside = !inside;
  }
  return inside;
}

/** Whether the point lies in the geometry and in none of its holes. */
export function contains(geometry: BoundaryGeometry, point: LonLat): boolean {
  return polygonParts(geometry).some(
    ([outer, ...holes]) =>
      ringContains(outer, point) && !holes.some((h) => ringContains(h, point)),
  );
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2),
        );
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

export function distanceToRingM(point: LonLat, ring: Ring): number {
  let best = Infinity;
  for (let i = 1; i < ring.length; i++)
    best = Math.min(
      best,
      toSegment([0, 0], project(ring[i - 1], point), project(ring[i], point)),
    );
  return best;
}

/** To the nearest edge, holes included. */
export function distanceToEdgeM(
  point: LonLat,
  geometry: BoundaryGeometry,
): number {
  return Math.min(
    ...polygonParts(geometry).flatMap((rings) =>
      rings.map((ring) => distanceToRingM(point, ring)),
    ),
  );
}

/** Smallest gap between two geometries; 0 where they overlap. */
export function gapM(a: BoundaryGeometry, b: BoundaryGeometry): number {
  const outer = (g: BoundaryGeometry): LonLat[] =>
    polygonParts(g).flatMap(([ring]) => ring);
  if (outer(a).some((p) => contains(b, p))) return 0;
  if (outer(b).some((p) => contains(a, p))) return 0;
  return Math.min(
    ...outer(a).map((p) => distanceToEdgeM(p, b)),
    ...outer(b).map((p) => distanceToEdgeM(p, a)),
  );
}

function crossing(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point): number =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function crossesItself(ring: Ring): boolean {
  const points = ring.map((p) => project(p, ring[0]));
  for (let i = 0; i < points.length - 1; i++)
    for (let j = i + 2; j < points.length - 1; j++)
      if (crossing(points[i], points[i + 1], points[j], points[j + 1]))
        return true;
  return false;
}

/** A drawn lot smaller or larger than this is a slip of the mouse. */
const MIN_OUTLINE_SQM = 20;
const MAX_OUTLINE_SQM = 2_000_000;

/** Why a drawn outline cannot be used; null: it can. */
export function outlineProblem(geometry: BoundaryGeometry): string | null {
  for (const ring of polygonParts(geometry).flat()) {
    const last = ring[ring.length - 1];
    if (ring[0][0] !== last[0] || ring[0][1] !== last[1])
      return "a ring is not closed";
    if (crossesItself(ring)) return "a ring crosses itself";
  }
  const area = geometryAreaSqm(geometry);
  if (area < MIN_OUTLINE_SQM) return "the area is too small";
  if (area > MAX_OUTLINE_SQM) return "the area is too large";
  return null;
}
