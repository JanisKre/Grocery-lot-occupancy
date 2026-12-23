import { describe, expect, it } from "vitest";
import { parseProposals } from "./outcome-proposals";

const RELEASE = `Example Stores Reports Third Quarter Results

Comparable sales increased 2.4% in the third quarter,
excluding fuel. Comparable transactions decreased 1.20% while average ticket rose 3.6%.
For the full year the company expects comparable sales growth of 3.0% to 4.0%.`;

describe("figures proposed from a release", () => {
  it("keeps a proposal whose quote stands in the release and names the number", () => {
    const answer = [
      "comparable_sales | 2.4 | Comparable sales increased 2.4% in the third quarter, excluding fuel.",
      'transactions | -1.2% | "Comparable transactions decreased 1.20% while average ticket rose 3.6%."',
    ].join("\n");
    expect(parseProposals(answer, RELEASE)).toEqual([
      {
        measure: "transactions",
        value: -1.2,
        quote:
          "Comparable transactions decreased 1.20% while average ticket rose 3.6%.",
      },
      {
        measure: "comparable_sales",
        value: 2.4,
        quote:
          "Comparable sales increased 2.4% in the third quarter, excluding fuel.",
      },
    ]);
  });

  it("drops what the release does not bear out", () => {
    const dropped = [
      // The sentence is not in the release.
      "comparable_sales | 5.1 | Comparable sales increased 5.1% in the third quarter.",
      // The quote is there, the number is not in it.
      "transactions | 7 | Comparable transactions decreased 1.20% while average ticket rose 3.6%.",
      // Out of range, no number, no quote, unknown measure, prose.
      "comparable_sales | 900 | Comparable sales increased 2.4% in the third quarter,",
      "comparable_sales | about two | Comparable sales increased 2.4% in the third quarter,",
      "comparable_sales | 2.4",
      "revenue_surprise | 2.4 | Comparable sales increased 2.4% in the third quarter,",
      "The release says sales grew.",
      "NONE",
    ].join("\n");
    expect(parseProposals(dropped, RELEASE)).toEqual([]);
  });

  it("takes the first line of a measure that holds", () => {
    const answer = [
      "comparable_sales | 9.9 | made up sentence that is long enough",
      "comparable_sales | 3 | For the full year the company expects comparable sales growth of 3.0% to 4.0%.",
      "comparable_sales | 2.4 | Comparable sales increased 2.4% in the third quarter,",
    ].join("\n");
    expect(parseProposals(answer, RELEASE).map((p) => p.value)).toEqual([3]);
  });
});
