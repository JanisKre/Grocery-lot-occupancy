import { beforeAll, describe, expect, it } from "vitest";
import { analyse } from "@shared/analysis/assemble";
import type { Estimate, FillBasis, ReturnMeasure } from "@shared/types";
import i18n from "@renderer/i18n";
import { EXAMPLE_QUERY, exampleInput } from "@renderer/test/exampleApi";
import {
  fillSentence,
  leftOutText,
  measureCount,
  measureText,
  moveSentence,
  quarterSentence,
  reportText,
  returnLabel,
  returnText,
  verdictLabel,
  verdictText,
} from "./analysisText";

const overview = analyse(exampleInput(), EXAMPLE_QUERY).overview();
const t = i18n.t;
const chain = overview.chains.find((r) => r.ticker === "EX1")!;
const base: Estimate = chain.estimate;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("verdictText", () => {
  const text = (
    change: Partial<Estimate>,
    options: Partial<Parameters<typeof verdictText>[2]> = {},
  ): string =>
    verdictText(
      t,
      { ...base, reason: null, ...change },
      { scope: "chain", knowledge: "hindsight", known: 0, ...options },
    );

  it("states a link only as strongly as the verdict", () => {
    expect(text({ verdict: "no-clear-link", r: 0.4 })).toMatch(/no clear link/);
    expect(text({ verdict: "points-to-link", r: 0.4 })).toMatch(
      /tended to go with a better reaction/,
    );
    expect(text({ verdict: "points-to-link", r: -0.4 })).not.toBe(
      text({ verdict: "points-to-link", r: 0.4 }),
    );
    expect(text({ verdict: "too-few", n: 5, needed: 12 })).toContain("5 of 12");
  });

  it("names a measure of fill that is not the one counted", () => {
    const states = [
      { verdict: "no-clear-link" },
      { verdict: "too-few", n: 5, needed: 12 },
    ] as const;
    for (const state of states) {
      expect(text(state)).not.toMatch(/adjusted|same image/);
      expect(text({ ...state, measure: "day-adjusted" })).toMatch(
        /Fill is adjusted for weekday and holidays here\.$/,
      );
      expect(text({ ...state, measure: "scene-adjusted" })).toMatch(
        /against other chains’ lots in the same image here\.$/,
      );
    }
  });

  it("says hindsight itself, and how much was known in time", () => {
    for (const verdict of ["no-clear-link", "points-to-link"] as const) {
      expect(text({ verdict, n: 36 }, { known: 4 })).toMatch(
        /^In hindsight, .*\(36 quarters\)\. .*4 of these quarters could have been known before it\.$/,
      );
      const known = text({ verdict }, { knowledge: "known" });
      expect(known).toMatch(/^Going by what was known before the report/);
      expect(known).not.toMatch(/hindsight/i);
    }
  });

  it("names what stands in the way instead of counting to zero", () => {
    const missing = text(
      { verdict: "too-few", n: 0, needed: 12 },
      { limit: "no-prices", ticker: "EX7" },
    );
    expect(missing).toBe("No answer yet: the share prices of EX7 are missing.");
  });

  it("gives no verdict for a window that is not tested", () => {
    const untested = { reason: "window-not-tested" as const };
    expect(text(untested)).toBe(t("analysis.verdict.notTested"));
    expect(verdictLabel(t, { ...base, ...untested })).toBe(
      t("analysis.verdictShort.not-tested"),
    );
  });

  it("never speaks of significance, forecasts or trades", () => {
    const every = [
      text({ verdict: "no-clear-link" }),
      text({ verdict: "points-to-link", r: 0.9 }),
      text({ verdict: "points-to-link", r: -0.9 }),
    ].join(" ");
    expect(every).not.toMatch(/significan|predict|buy|sell|prove/i);
  });
});

describe("measures and returns", () => {
  it("names the reason instead of a value", () => {
    const thin = overview.quarters.find((q) => q.change.status === "thin")!;
    expect(measureText(t, thin.change, "change", false)).toBe(
      t("analysis.notEnough"),
    );
    expect(measureText(t, thin.change, "change", true)).toMatch(/pp/);
    expect(measureCount(t, thin.change)).toMatch(/^\d+ of 30 stores/);

    const unpriced = overview.quarters.find((q) => q.ticker === "EX7")!;
    expect(unpriced.return.value).toBeNull();
    expect(returnText(t, unpriced.return)).toBe(
      t(`analysis.returnMissing.${unpriced.return.reason!}`),
    );
  });

  it("tells the share's own move from the one against the market", () => {
    const move = (own: number | null, value: number | null): string =>
      moveSentence(
        t,
        { marketAdjusted: true, reason: null, own, value } as ReturnMeasure,
        "quarter",
      );
    expect(move(5.3, 2)).toBe(
      "Over the quarter the share rose 5.3%, 2.0 percentage points more than the market.",
    );
    expect(move(5.3, -2)).toMatch(/rose 5\.3%, 2\.0 .* less than the market/);
    expect(move(-5.3, 2)).toMatch(/fell 5\.3% .* better than the market/);
    expect(move(-5.3, -2)).toMatch(/fell 5\.3% .* worse than the market/);
    expect(move(5.3, 0.01)).toMatch(/the same as the market/);
    expect(
      moveSentence(
        t,
        {
          marketAdjusted: false,
          reason: null,
          own: 1,
          value: 1,
        } as ReturnMeasure,
        "announcement",
      ),
    ).toMatch(/rose 1\.0%; there is no market series/);
  });

  it("gives the real basis of a change in fill", () => {
    const sentence = fillSentence(t, chain.latest!);
    const { n } = chain.latest!.change;
    expect(sentence).toMatch(/^Quarter to Oct 31, 2026: lots/);
    expect(sentence).toContain(
      `${n} stores compared, ${chain.latest!.pairImages.now} images`,
    );
  });

  it("says why a shown quarter is not part of the result", () => {
    const used = overview.quarters.find((q) => q.leftOut == null)!;
    expect(leftOutText(t, used, "chain")).toBeNull();
    const alone = { ...used, leftOut: "too-few-chains" as const };
    expect(leftOutText(t, alone, "chain")).toBeNull();
    expect(leftOutText(t, alone, "pooled")).toMatch(/fewer than 3 chains/);
    expect(
      leftOutText(
        t,
        { ...used, inEstimate: false, leftOut: "too-few-pairs" },
        "chain",
      ),
    ).toMatch(/fewer than 30/);
  });

  it("calls only a market-adjusted move one against the market", () => {
    expect(returnLabel(t, "announcement", true)).toMatch(/minus the market/);
    expect(returnLabel(t, "announcement", false)).toMatch(/not market-adj/);
    expect(returnLabel(t, "announcement", false)).not.toMatch(
      /minus|abnormal/i,
    );
  });

  it("writes a level against the neighbors in points, not in percent", () => {
    const quarter = {
      ...chain.latest!,
      level: {
        ...chain.latest!.level,
        value: -2.5,
        se: null,
        thin: null,
        status: "ok" as const,
      },
    };
    const read = (measure: FillBasis): string =>
      quarterSentence(t, quarter, "announcement", "level", true, measure);
    expect(read("fill")).toContain("Fill rate: -2.5%");
    expect(read("scene-adjusted")).toMatch(
      /Fill less the neighbors’: −2\.5\spp/,
    );
  });

  it("reads a quarter out in one sentence", () => {
    const quarter = chain.latest!;
    const sentence = quarterSentence(
      t,
      quarter,
      "announcement",
      "change",
      false,
      "fill",
    );
    expect(sentence).toContain(reportText(t, quarter));
    expect(sentence).toContain(`${quarter.change.n} stores compared`);
    expect(sentence).not.toContain(t("analysis.heldOutQuarter"));
    expect(
      quarterSentence(
        t,
        { ...quarter, heldOut: true },
        "announcement",
        "change",
        false,
        "fill",
      ),
    ).toContain(t("analysis.heldOutQuarter"));
  });
});
