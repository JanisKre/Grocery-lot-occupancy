import { describe, expect, it } from "vitest";
import type { Store, StoreOccupancy } from "@shared/types";
import { isDone } from "./useAnalyse";

const store = { id: "a", lot: { areaSqm: 6000 } } as unknown as Store;
const occupancy = (
  images: number,
  counted: number,
  failed = 0,
): StoreOccupancy => ({ images, counted, failed }) as unknown as StoreOccupancy;

describe("isDone", () => {
  it("keeps a store open whose counting was stopped half-way", () => {
    expect(isDone(store, undefined)).toBe(false);
    expect(isDone(store, occupancy(4, 0))).toBe(false);
    expect(isDone(store, occupancy(4, 2))).toBe(false);
    expect(isDone(store, occupancy(4, 4))).toBe(true);
  });

  it("does not wait for images that could not be loaded", () => {
    expect(isDone(store, occupancy(4, 3, 1))).toBe(true);
    // With nothing counted at all, another try is worth it.
    expect(isDone(store, occupancy(4, 0, 4))).toBe(false);
  });

  it("has nothing to do at a store whose lot is another shop's too", () => {
    expect(isDone({ ...store, ownLot: false }, undefined)).toBe(true);
  });
});
