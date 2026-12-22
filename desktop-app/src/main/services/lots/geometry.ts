import { difference } from "@turf/difference";
import { feature, featureCollection } from "@turf/helpers";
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

/** Above 0: from p over q to r is a left turn. */
const turn = (p: Point, q: Point, r: Point): number =>
  (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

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

function nearestOnSegment(p: Point, a: Point, b: Point): Point {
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
  return [a[0] + t * dx, a[1] + t * dy];
}

export function distanceToRingM(point: LonLat, ring: Ring): number {
  let best = Infinity;
  for (let i = 1; i < ring.length; i++)
    best = Math.min(
      best,
      Math.hypot(
        ...nearestOnSegment(
          [0, 0],
          project(ring[i - 1], point),
          project(ring[i], point),
        ),
      ),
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

const unproject = ([x, y]: Point, origin: LonLat): LonLat => [
  origin[0] + x / metresPerDegreeLon(origin[1]),
  origin[1] + y / METRES_PER_DEGREE,
];

/** Counter-clockwise, without the first point repeated (monotone chain). */
function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (from: readonly Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of from) {
      while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, p) <= 0)
        out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The part of a convex shape nearer to `a` than to `b`. */
function nearerTo(shape: readonly Point[], a: Point, b: Point): Point[] {
  const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const past = (p: Point): number =>
    (p[0] - middle[0]) * (b[0] - a[0]) + (p[1] - middle[1]) * (b[1] - a[1]);
  return shape.flatMap((p, i) => {
    const next = shape[(i + 1) % shape.length];
    const [here, there] = [past(p), past(next)];
    const kept = here <= 0 ? [p] : [];
    if (here * there >= 0) return kept;
    const t = here / (here - there);
    const cut: Point = [
      p[0] + t * (next[0] - p[0]),
      p[1] + t * (next[1] - p[1]),
    ];
    return [...kept, cut];
  });
}

/** Where two outlines come closest; the same point twice where they touch. */
function closestPoints(
  a: readonly Point[],
  b: readonly Point[],
): [Point, Point] {
  let best: [Point, Point] = [a[0], b[0]];
  let gap = Infinity;
  const look = (
    points: readonly Point[],
    ring: readonly Point[],
    swap: boolean,
  ): void => {
    for (const p of points)
      for (let i = 1; i < ring.length; i++) {
        const q = nearestOnSegment(p, ring[i - 1], ring[i]);
        const away = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (away < gap) [gap, best] = [away, swap ? [q, p] : [p, q]];
      }
  };
  look(a, b, false);
  look(b, a, true);
  return best;
}

const CIRCLE_POINTS = 16;
/** Nearer than this, two buildings share a wall. */
const TOUCHING_M = 0.5;

/**
 * The ground within `reachM` of a shape (its ring, or one point), up to half
 * way to each of the `others`. The shape is taken without its recesses and
 * the border with another one as a straight line, which is close enough for
 * an area a person checks. Null: nothing is left.
 */
export function surroundingsOf(
  shape: Ring,
  reachM: number,
  others: readonly Ring[],
): BoundaryGeometry | null {
  const origin = shape[0];
  const own = shape.map((p) => project(p, origin));
  const centre = project(ringCentroid(shape), origin);
  let area = convexHull(
    own.flatMap(([x, y]) =>
      Array.from({ length: CIRCLE_POINTS }, (_, i): Point => {
        const angle = (2 * Math.PI * i) / CIRCLE_POINTS;
        return [x + reachM * Math.cos(angle), y + reachM * Math.sin(angle)];
      }),
    ),
  );
  for (const other of others) {
    let [a, b] = closestPoints(
      own,
      other.map((p) => project(p, origin)),
    );
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < TOUCHING_M) {
      // Wall to wall: across the line between the two centres.
      const to = project(ringCentroid(other), origin);
      const [dx, dy] = [to[0] - centre[0], to[1] - centre[1]];
      [a, b] = [
        [a[0] - dx, a[1] - dy],
        [a[0] + dx, a[1] + dy],
      ];
    }
    area = nearerTo(area, a, b);
  }
  if (area.length < 3) return null;
  const ring = [...area, area[0]].map((p) => unproject(p, origin));
  return { type: "Polygon", coordinates: [ring] };
}

/** Ground two geometries have in common, m². */
export function overlapSqm(a: BoundaryGeometry, b: BoundaryGeometry): number {
  const rest = difference(featureCollection([feature(a), feature(b)]));
  const left = rest ? geometryAreaSqm(rest.geometry as BoundaryGeometry) : 0;
  return Math.max(0, geometryAreaSqm(a) - left);
}

function crossing(a: Point, b: Point, c: Point, d: Point): boolean {
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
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
