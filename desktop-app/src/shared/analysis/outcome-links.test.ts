import { describe, expect, it } from "vitest";
import { LINK_OUTCOMES, OutcomeLinksSchema } from "../types";
import { analyse, type AnalysisInput } from "./assemble";
import { buildExample } from "./example";
import { EXAMPLE_SILENT_TICKER, exampleOutcomes } from "./outcome-example";
import {
  outcomeKey,
  outcomeLinks,
  pairedTickers,
  type OutcomeLinksInput,
} from "./outcome-links";

const example = buildExample();

function linksInput(
  change: Partial<AnalysisInput> = {},
  includeHeldOut = false,
): OutcomeLinksInput {
  const input = { ...example, ...change };
  const { quarters } = analyse(input, {
    watchlistId: "w",
    window: "announcement",
    knowledge: "hindsight",
    includeHeldOut,
  }).overview();
  return {
    synthetic: input.synthetic,
    quarters,
    outcomes: exampleOutcomes(quarters, input.now),
    opened: input.opened,
    includeHeldOut,
    marketAdjusted: true,
    measure: "fill",
  };
}

const invented = linksInput();
// The same figures treated as real ones: the held-out period applies.
const real = linksInput({ synthetic: false });
const opened = linksInput({ synthetic: false, opened: new Set(["EX1"]) }, true);

describe("the links from fill to the share price", () => {
  it("gives one estimate per step, over all chains and for one", () => {
    for (const ticker of [null, "EX1"]) {
      const links = outcomeLinks(invented, ticker)!;
      expect(OutcomeLinksSchema.safeParse(links).error).toBeUndefined();
      expect(links.links.map((l) => l.outcome)).toEqual([...LINK_OUTCOMES]);
      for (const { estimate, withFill } of links.links) {
        expect(estimate.reason).toBeNull();
        expect(estimate.low!).toBeLessThan(estimate.r!);
        expect(estimate.high!).toBeGreaterThan(estimate.r!);
        expect(estimate.n).toBeLessThanOrEqual(withFill);
      }
    }
    // Built that way: the first step of the example is the clearest.
    const [visits, , , move] = outcomeLinks(invented, null)!.links;
    expect(visits.estimate.r!).toBeGreaterThan(move.estimate.r!);
    expect(visits.estimate.marketAdjusted).toBe(false);
    expect(move.estimate.marketAdjusted).toBe(true);
  });

  it("has the return's estimate of the analysis itself", () => {
    const { pooled } = analyse(example, {
      watchlistId: "w",
      window: "announcement",
      knowledge: "hindsight",
      includeHeldOut: false,
    }).overview();
    const { r, low, high, n } = outcomeLinks(invented, null)!.links[3].estimate;
    expect({ r, low, high, n }).toEqual({
      r: pooled.r,
      low: pooled.low,
      high: pooled.high,
      n: pooled.n,
    });
  });

  it("gives no estimate for what a chain does not report", () => {
    const [visits, sales] = outcomeLinks(
      invented,
      EXAMPLE_SILENT_TICKER,
    )!.links;
    expect(visits).toMatchObject({
      withOutcome: 0,
      estimate: { verdict: "too-few", r: null, n: 0 },
    });
    expect(sales.estimate.r).not.toBeNull();
    expect(outcomeLinks(invented, "NONE")).toBeNull();
  });

  it("withholds every figure of the held-out period", () => {
    const links = outcomeLinks(real, "EX1")!;
    const heldOut = links.quarters.filter((q) => q.heldOut);
    expect(heldOut.length).toBeGreaterThan(0);
    for (const { values } of heldOut)
      for (const outcome of LINK_OUTCOMES)
        expect(values[outcome]).toEqual({ value: null, reason: "held-out" });
    // Asking for it is not enough: the period has to be opened.
    const asked = outcomeLinks({ ...real, includeHeldOut: true }, "EX1")!;
    expect(asked.quarters.filter((q) => q.heldOut)).toEqual(heldOut);
  });

  it("shows opened quarters but never estimates with them", () => {
    const links = outcomeLinks(opened, "EX1")!;
    const shown = links.quarters.filter((q) => q.heldOut);
    expect(shown.some((q) => q.values.transactions.value != null)).toBe(true);
    const before = outcomeLinks(real, "EX1")!;
    expect(links.links).toEqual(before.links);
    // Another chain's stays closed.
    for (const q of outcomeLinks(opened, "EX2")!.quarters)
      if (q.heldOut) expect(q.values.comparable_sales.value).toBeNull();
  });

  it("names the chains whose fill meets a figure", () => {
    expect(pairedTickers(real, "EX1", "transactions")).toEqual(["EX1"]);
    expect(pairedTickers(real, null, "transactions")).not.toContain(
      EXAMPLE_SILENT_TICKER,
    );
    const onlyHeldOut = {
      ...real,
      quarters: real.quarters.filter((q) => q.heldOut),
    };
    expect(pairedTickers(onlyHeldOut, null, "comparable_sales")).toEqual([]);
  });

  it("invents the same figures every time and marks them", () => {
    const again = exampleOutcomes(invented.quarters, example.now);
    expect(again).toEqual(invented.outcomes);
    for (const { info } of again.values())
      expect(info.source).toBe("synthetic");
    expect(again.has(outcomeKey("EX1", "transactions"))).toBe(true);
  });
});
