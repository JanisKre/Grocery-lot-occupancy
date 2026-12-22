import { describe, expect, it } from "vitest";
import { SeriesSceneSchema } from "../image-series";
import {
  AnalysisOverviewSchema,
  ChainAnalysisSchema,
  RETURN_WINDOWS,
  SEGMENTS,
  StoreSchema,
  type AnalysisQuery,
  type ChainRow,
} from "../types";
import { analyse, quarterEndsOf } from "./assemble";
import { EXAMPLE_CHAINS, buildExample } from "./example";
import { MIN_PAIRS, median } from "./fill";
import { storeOccupancy } from "./occupancy";

const example = buildExample();
const query: AnalysisQuery = {
  watchlistId: "example",
  window: "announcement",
  knowledge: "hindsight",
  includeHeldOut: false,
};
const overview = analyse(example, query).overview();
const row = (ticker: string): ChainRow =>
  overview.chains.find((c) => c.ticker === ticker)!;

describe("the example watchlist", () => {
  it("is the same every time", () => {
    expect(buildExample()).toEqual(example);
  });

  it("is made of invented chains and marked synthetic throughout", () => {
    for (const chain of EXAMPLE_CHAINS) expect(chain.ticker).toMatch(/^EX\d+$/);
    for (const store of example.stores) {
      StoreSchema.parse(store);
      expect(store.source).toBe("synthetic");
      expect(store.state).toBeNull();
      // Open Atlantic, far from every coast.
      expect(store.lon).toBeGreaterThan(-51);
      expect(store.lon).toBeLessThan(-49);
    }
    for (const scenes of example.scenes.values())
      for (const scene of scenes) expect(scene.image.kind).toBe("synthetic");
    SeriesSceneSchema.parse([...example.scenes.values()][0][0]);
    expect(overview.provenance.synthetic).toBe(true);
    expect(overview.provenance.limitations).toContain("synthetic-example");
    expect(overview.provenance.sources.every((s) => !s.pilotOnly)).toBe(true);
  });

  it("covers three segments and about ten years", () => {
    AnalysisOverviewSchema.parse(overview);
    for (const segment of SEGMENTS)
      expect(
        EXAMPLE_CHAINS.filter((c) => c.segment === segment).length,
      ).toBeGreaterThanOrEqual(3);
    expect(overview.quarters.some((q) => q.segmentGap != null)).toBe(true);
    const ends = overview.quarters.map((q) => q.periodEnd).sort();
    expect(ends[0] < "2016-06-30").toBe(true);
    expect(ends.at(-1)! > "2026-06-30").toBe(true);
  });

  it("shows every state a view has to handle", () => {
    expect(row("EX1").estimate.r).not.toBeNull();
    expect(row("EX4").delistedIn).toBe(2021);
    expect(row("EX7")).toMatchObject({ gap: "no-prices", prices: null });
    expect(row("EX11").estimate.verdict).toBe("too-few");
    const statuses = new Set(overview.quarters.map((q) => q.change.status));
    expect([...statuses].sort()).toEqual(["none", "ok", "thin", "too-few"]);
    expect(
      overview.quarters.filter((q) => q.announcementStatus === "pick"),
    ).toHaveLength(1);
    // Nothing is held out of the example.
    expect(overview.quarters.some((q) => q.heldOut)).toBe(false);
  });

  it("counts the same images as used per store and in the summary", () => {
    const rows = example.stores.map((store) =>
      storeOccupancy(
        store,
        example.scenes.get(store.id) ?? [],
        example.instrument,
        quarterEndsOf(example.reference, store),
      ),
    );
    const sum = (values: readonly number[]): number =>
      values.reduce((a, b) => a + b, 0);
    const used = sum(overview.provenance.sources.map((s) => s.images));
    expect(used).toBeGreaterThan(0);
    expect(sum(rows.map((r) => r.usable))).toBe(used);
    expect(rows.some((r) => r.leftOut === "shared-lot")).toBe(true);
    for (const row of rows)
      expect(row.usable).toBe(row.leftOut ? 0 : row.fillImages);
  });

  it("lists the images of a chain that enter its figures, one by one", () => {
    for (const knowledge of ["hindsight", "known"] as const) {
      const chain = analyse(example, { ...query, knowledge }).chain("EX1")!;
      ChainAnalysisSchema.parse(chain);
      const { images, provenance } = chain;
      const used = provenance.sources.reduce((n, s) => n + s.images, 0);
      expect(images).toHaveLength(used);
      expect(images.map((i) => i.date)).toEqual(
        images.map((i) => i.date).sort(),
      );
      const [{ storeId, typical }] = images;
      const own = images.filter((i) => i.storeId === storeId);
      expect(typical).toBe(median(own.map((i) => i.fill)));
      if (knowledge === "hindsight") {
        const store = example.stores.find((s) => s.id === storeId)!;
        const scenes = example.scenes.get(storeId)!;
        const ends = quarterEndsOf(example.reference, store);
        const row = storeOccupancy(store, scenes, example.instrument, ends);
        expect(typical).toBeCloseTo(row.typicalFill!, 9);
      }
    }
  });

  it("keeps some quarters when only known images count", () => {
    const known = analyse(example, { ...query, knowledge: "known" });
    const ok = (quarters: typeof overview.quarters): number =>
      quarters.filter((q) => q.change.n >= MIN_PAIRS).length;
    expect(ok(known.overview().quarters)).toBeGreaterThan(0);
    expect(ok(known.overview().quarters)).toBeLessThan(ok(overview.quarters));
  });

  it("answers for every window, with a coefficient for the report only", () => {
    for (const window of RETURN_WINDOWS) {
      const { pooled, quarters } = analyse(example, {
        ...query,
        window,
      }).overview();
      expect(quarters.some((q) => q.return.value != null)).toBe(true);
      expect(pooled.r != null).toBe(window === "announcement");
    }
  });
});
