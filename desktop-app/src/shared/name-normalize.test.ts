import { describe, expect, it } from "vitest";
import {
  addressKey,
  businessNameKey,
  normalisePlaceQuery,
} from "./name-normalize";

describe("businessNameKey", () => {
  it("drops legal forms, punctuation and accents", () => {
    expect(businessNameKey("The Kroger Co.")).toBe("the kroger");
    expect(businessNameKey("Lowe's")).toBe(businessNameKey("LOWES"));
    expect(businessNameKey("Costco Wholesale Corporation")).toBe(
      "costco wholesale",
    );
    expect(businessNameKey("Café Market, LLC")).toBe("cafe market");
  });

  it("keeps a query that is only a legal form", () => {
    expect(normalisePlaceQuery("Co.")).toBe("Co.");
  });
});

describe("addressKey", () => {
  it("treats written-out and abbreviated street words alike", () => {
    expect(addressKey("100 North Main Street, Mason, OH 45040-1234")).toBe(
      addressKey("100 N Main St., Mason, OH 45040, USA"),
    );
  });

  it("keeps different houses apart", () => {
    expect(addressKey("100 Main St")).not.toBe(addressKey("102 Main St"));
  });
});
