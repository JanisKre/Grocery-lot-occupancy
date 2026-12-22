import { describe, expect, it } from "vitest";
import { METRES_PER_DEGREE, metresPerDegreeLon } from "@shared/geo";
import type { Polygon } from "@shared/types";
import {
  decodeVehicles,
  encodeVehicles,
  type StoredVehicle,
  type StoredVehicles,
} from "./box-codec";
import { deriveOnLot, deriveWithEdge } from "./derive";

const LAT = 40;
const LON = -83;
const at = (east: number, north: number): [number, number] => [
  LON + east / metresPerDegreeLon(LAT),
  LAT + north / METRES_PER_DEGREE,
];
const rect = (w: number, s: number, e: number, n: number): Polygon => ({
  type: "Polygon",
  coordinates: [[at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)]],
});

const THRESHOLDS = [0.1, 0.3, 0.5, 0.7];
const vehicle = (
  [lon, lat]: [number, number],
  score: number,
  roof = -1,
): StoredVehicle => ({
  lon,
  lat,
  score,
  roof,
  kept: [
    THRESHOLDS.reduce((mask, t, i) => (score >= t ? mask | (1 << i) : mask), 0),
  ],
});

/** Three fixtures on a store roof, a packed deck and ten cars on the lot. */
const scene: StoredVehicles = {
  roofs: [400, 900],
  vehicles: [
    ...[5, 10, 15].map((m) => vehicle(at(m, m), 0.35, 0)),
    ...Array.from({ length: 20 }, (_, i) =>
      vehicle(
        at(53 + (i % 5) * 5, 53 + Math.floor(i / 5) * 5),
        0.2 + (i % 7) / 10,
        1,
      ),
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      vehicle(at(-30 + i * 3, -20), 0.15 + i / 15),
    ),
  ],
};

describe("vehicle store codec", () => {
  it("round-trips vehicles, roofs and corners", () => {
    const original = structuredClone(scene);
    original.vehicles[0].corners = [at(4, 4), at(6, 4), at(6, 6), at(4, 6)];
    const decoded = decodeVehicles(encodeVehicles(original));
    expect(decoded.roofs).toEqual(original.roofs);
    expect(decoded.vehicles).toHaveLength(original.vehicles.length);
    decoded.vehicles.forEach((v, i) => {
      const o = original.vehicles[i];
      expect([v.lon, v.lat, v.roof, v.kept]).toEqual([
        o.lon,
        o.lat,
        o.roof,
        o.kept,
      ]);
      expect(v.score).toBeCloseTo(o.score, 5);
    });
    decoded.vehicles[0].corners!.forEach(([lon, lat], c) => {
      expect(lon).toBeCloseTo(original.vehicles[0].corners![c][0], 9);
      expect(lat).toBeCloseTo(original.vehicles[0].corners![c][1], 9);
    });
    expect(decoded.vehicles[1].corners).toBeUndefined();
  });

  it("rejects a damaged store", () => {
    const blob = encodeVehicles(scene);
    expect(() => decodeVehicles(blob.subarray(0, blob.length - 4))).toThrow();
    expect(() => decodeVehicles(Buffer.from([1, 2, 3]))).toThrow();
  });
});

describe("deriveOnLot", () => {
  it("drops roof fixtures, keeps a packed deck until it thins out", () => {
    const { counts } = deriveOnLot(scene, THRESHOLDS.length, null);
    // 0.1: 20 on the deck and 10 on the ground.
    expect(counts[0]).toBe(30);
    // 0.5: fewer than 15 are left on the deck, so it counts as a roof.
    expect(counts[2]).toBe(
      scene.vehicles.filter((v) => v.roof < 0 && v.score >= 0.5).length,
    );
  });

  it("keeps a deck the outline cuts through", () => {
    // The outline takes the west half of the deck: 12 of its vehicles.
    const lot = rect(50, 50, 64, 80);
    expect(deriveOnLot(scene, THRESHOLDS.length, lot).counts[0]).toBe(12);
  });

  it("marks each vehicle with the thresholds it is on the lot at", () => {
    const { counts, kept } = deriveOnLot(scene, THRESHOLDS.length, null);
    expect(
      THRESHOLDS.map(
        (_, t) => kept.filter((k) => k && ((k[0] >>> t) & 1) === 1).length,
      ),
    ).toEqual(counts);
    expect(kept.slice(0, 3)).toEqual([null, null, null]);
  });
});

describe("deriveWithEdge", () => {
  // 1 m inside, 1 m outside, deep inside, 1 m outside.
  const lot = rect(100, 100, 140, 140);
  const vehicles: StoredVehicles = {
    roofs: [],
    vehicles: [at(101, 120), at(99, 120), at(120, 120), at(120, 141)].map((p) =>
      vehicle(p, 0.2),
    ),
  };

  it("counts edge vehicles out when shrunk and in when grown", () => {
    expect(deriveWithEdge(vehicles, 1, lot, 2)).toMatchObject({
      counts: [2],
      edge: { low: [1], high: [4] },
    });
    expect(deriveWithEdge(vehicles, 1, lot, 0.5).edge).toEqual({
      low: [2],
      high: [2],
    });
  });
});
