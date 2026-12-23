import { describe, expect, it } from "vitest";
import { ABSENCE_REASONS, type SeriesScene } from "../image-series";
import { archived, counted } from "../image-series.test-support";
import { EXCLUSION_REASONS, type ExclusionReason } from "../types";
import {
  awaitsMap,
  closedOn,
  estimateReasonOf,
  imageExclusion,
  lotCapacity,
  lotUnanswered,
  ownFillExclusion,
  storeExclusion,
} from "./admissibility";

const store = { ticker: "KR", ownLot: true };
const good = counted(archived("2023-05-10"), [12, 10, 8]);
const instrument = { detector: "lot_vehicles 1", threshold: 0.3 };

describe("imageExclusion", () => {
  it("admits a counted, dated, sharp, complete and masked image", () => {
    expect(imageExclusion(good, store, instrument)).toBeNull();
    // Nobody confirmed the lot yet: included, and counted as unconfirmed.
    expect(imageExclusion(good, { ticker: null })).toBeNull();
  });

  const image = (extra: Partial<SeriesScene["image"]>): SeriesScene => ({
    ...good,
    image: { ...good.image, ...extra },
  });
  const cases: Array<[ExclusionReason, string, SeriesScene]> = [
    ["not-counted", "queued", { ...good, status: "queued" }],
    ["not-counted", "without counts", { ...good, counts: undefined }],
    ["stale", "counted by another detector", { ...good, model: "other" }],
    ["stale", "with another fixed threshold", { ...good, standard: 0.4 }],
    ["stale", "marked stale", { ...good, stale: true }],
    ["duplicate", "repeating another", { ...good, duplicateOf: "x" }],
    [
      "excluded-by-user",
      "taken out by hand",
      { ...good, review: { excluded: "snow", reviewedAt: "2026-12-01" } },
    ],
    ["no-exact-date", "without a date", image({ capturedAt: null })],
    [
      "no-exact-date",
      "dated to the month",
      counted(archived("2023-05-01", "USDA FSA"), [12, 10, 8]),
    ],
    [
      "unknown-source",
      "of a vendor nobody classed",
      counted(archived("2023-05-10", "New Vendor"), [12, 10, 8]),
    ],
    [
      "unknown-source",
      "of unknown origin",
      counted(archived("2023-05-10", ""), [12, 10, 8]),
    ],
    ["too-coarse", "at 0.36 m", image({ resolutionM: 0.36 })],
    ["too-coarse", "of unknown resolution", image({ resolutionM: null })],
    ["incomplete", "with missing tiles", { ...good, tileCoverage: 0.94 }],
    ["no-roof-mask", "without footprints", { ...good, roofMask: null }],
    [
      "no-outline",
      "without an outline",
      { ...good, outline: { kind: "none" } },
    ],
    ...ABSENCE_REASONS.map((absence): (typeof cases)[number] => [
      absence,
      "marked so in its series",
      { ...good, absence },
    ]),
    ["store-closed", "of Christmas Day", image({ capturedAt: "2023-12-25" })],
  ];
  it.each(cases)("rejects as %s an image %s", (reason, _what, scene) => {
    expect(imageExclusion(scene, store, instrument)).toBe(reason);
  });

  it("rejects every image of a store that shares its lot", () => {
    expect(imageExclusion(good, { ...store, ownLot: false })).toBe(
      "shared-lot",
    );
  });

  it("rejects an estimated area until a person made it an outline", () => {
    const lot = {
      polygon: { type: "Polygon" as const, coordinates: [] },
      areaSqm: 3_000,
      source: "estimated" as const,
      date: "2026-12-22",
      needsCheck: true,
      mayBeShared: ["other-buildings" as const],
    };
    // Whether the lot is shared is asked once there is one.
    for (const ownLot of [true, undefined]) {
      const of = { ticker: "KR", ownLot, lot };
      expect(imageExclusion(good, of)).toBe("lot-estimated");
      expect(ownFillExclusion(good, of)).toBe("lot-estimated");
      expect(storeExclusion(of)).toBe("lot-estimated");
      expect(lotUnanswered(of)).toBe(false);
      expect(lotCapacity(of)).toBeNull();
    }
    const drawn = { ...lot, source: "manual" as const, needsCheck: false };
    const of = { ticker: "KR", ownLot: true, lot: drawn };
    expect(imageExclusion(good, of)).toBeNull();
    expect(lotCapacity(of)).toBe(100);
  });

  it("tells what the map still has to answer from what it answered", () => {
    const lot = {
      polygon: { type: "Polygon" as const, coordinates: [] },
      areaSqm: 3_000,
      source: "estimated" as const,
      date: "2026-12-22",
      needsCheck: true,
    };
    const silent = { ...lot, estimateReason: "no-map-answer" as const };
    const unmapped = { ...lot, estimateReason: "not-mapped" as const };
    // A list of an earlier version does not say why.
    expect(estimateReasonOf({ lot })).toBe("no-map-answer");
    expect(
      estimateReasonOf({ lot: { ...unmapped, source: "osm" } }),
    ).toBeNull();
    expect(awaitsMap({ lot: silent }, [good])).toBe(true);
    expect(awaitsMap({ lot: unmapped }, [good])).toBe(false);
    expect(awaitsMap({ lot: silent, ownLot: false }, [good])).toBe(false);

    const unmasked: SeriesScene = { ...good, roofMask: null };
    expect(awaitsMap({ lot: unmapped }, [good, unmasked])).toBe(true);
    const noBuildings: SeriesScene = { ...unmasked, noBuildings: true };
    expect(awaitsMap({ lot: unmapped }, [noBuildings])).toBe(false);
    // It enters no figure all the same.
    expect(imageExclusion(noBuildings, store)).toBe("no-roof-mask");
  });

  it("rejects a store until the question about its lot is answered", () => {
    const lot = {
      polygon: { type: "Polygon" as const, coordinates: [] },
      areaSqm: 3_000,
      source: "osm" as const,
      date: "2026-12-22",
      needsCheck: false,
    };
    const flagged = { ...lot, mayBeShared: ["other-store" as const] };
    const asked = { ticker: "KR", lot: flagged };
    expect(imageExclusion(good, asked)).toBe("lot-unanswered");
    expect(imageExclusion(good, { ...asked, ownLot: true })).toBeNull();
    expect(imageExclusion(good, { ...asked, ownLot: false })).toBe(
      "shared-lot",
    );
    // Without a sign nobody has to answer; the store is only counted.
    expect(imageExclusion(good, { ticker: "KR", lot })).toBeNull();
  });

  it("has a rejecting case for every reason decided here", () => {
    const tested = new Set([
      ...cases.map(([reason]) => reason),
      ...["shared-lot", "lot-estimated", "lot-unanswered"],
    ]);
    // Three depend on the chain's quarters (assemble.test.ts), two on the
    // measure of fill (adjustments.test.ts).
    expect(EXCLUSION_REASONS.filter((r) => !tested.has(r))).toEqual([
      "outside-quarters",
      "no-quarters",
      "not-known-in-time",
      "day-effect-unknown",
      "no-scene-peer",
    ]);
  });

  it("admits the limits themselves", () => {
    expect(imageExclusion(image({ resolutionM: 0.35 }), store)).toBeNull();
    expect(imageExclusion({ ...good, tileCoverage: 0.95 }, store)).toBeNull();
  });
});

describe("closedOn", () => {
  it("knows the days on which a chain's stores are closed", () => {
    expect(closedOn("KR", "2023-12-25")).toBe(true);
    expect(closedOn("TGT", "2023-12-25")).toBe(true);
    // Open at Christmas, or not known.
    for (const ticker of ["CVS", "WBA", "ACI", "SFM", null])
      expect(closedOn(ticker, "2023-12-25")).toBe(false);
    expect(closedOn("KR", "2023-11-23")).toBe(false);
    expect(closedOn("WMT", "2023-11-23")).toBe(true);
    expect(closedOn("WMT", "2019-11-28")).toBe(false);
    for (const day of ["2023-01-01", "2023-04-09", "2023-05-29", "2023-07-04"])
      expect(closedOn("COST", day)).toBe(true);
    expect(closedOn("COST", "2023-07-05")).toBe(false);
  });
});
