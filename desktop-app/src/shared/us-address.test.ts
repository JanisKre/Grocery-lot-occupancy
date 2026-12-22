import { describe, expect, it } from "vitest";
import { US_STATES, addressRegion, stateCode } from "./us-address";

describe("stateCode", () => {
  it("reads codes and names in any case", () => {
    expect(stateCode("oh")).toBe("OH");
    expect(stateCode(" New  York ")).toBe("NY");
    expect(stateCode("Bavaria")).toBeNull();
    expect(US_STATES).toHaveLength(51);
  });
});

describe("addressRegion", () => {
  it("reads state and ZIP code at the end of an address", () => {
    expect(addressRegion("100 Main St, Mason, OH 45040")).toEqual({
      state: "OH",
      postcode: "45040",
    });
    expect(
      addressRegion("100 Main St, Mason, Ohio 45040-1234, United States"),
    ).toEqual({ state: "OH", postcode: "45040" });
    expect(addressRegion("1 Pine Ave, Reno, NV")).toEqual({
      state: "NV",
      postcode: null,
    });
  });

  it("does not take a street for a state", () => {
    expect(addressRegion("100 Virginia Avenue")).toEqual({
      state: null,
      postcode: null,
    });
  });
});
