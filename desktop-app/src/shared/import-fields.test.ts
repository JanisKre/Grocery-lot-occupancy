import { describe, expect, it } from "vitest";
import { ColumnOverridesSchema, columnHint } from "./import-fields";

describe("column hints", () => {
  it("recognises the common column types", () => {
    expect(columnHint([])).toBe("empty");
    expect(columnHint(["", " "])).toBe("empty");
    expect(columnHint(["Kroger Mason", "Kroger Reading"])).toBe("text");
    expect(columnHint(["45040", "01067-1234"])).toBe("postcode");
    expect(columnHint(["OH", "KY", "in"])).toBe("state");
    expect(columnHint(["39.10312", "61.21806"])).toBe("latitude");
    expect(columnHint(["-84.51202", "-149.90028"])).toBe("longitude");
    expect(columnHint(["12.5", "3"])).toBe("number");
    expect(columnHint(["KR", "COST", "WMT"])).toBe("ticker");
  });

  it("needs most values to match", () => {
    expect(columnHint(["45040", "Mason", "Reading"])).toBe("text");
  });
});

describe("column overrides", () => {
  it("allows one field per column only", () => {
    const accepts = (value: unknown): boolean =>
      ColumnOverridesSchema.safeParse(value).success;
    expect(accepts({ name: "Store", city: "Town" })).toBe(true);
    expect(accepts({ name: "Store", city: "Store" })).toBe(false);
    expect(accepts({ bogus: "x" })).toBe(false);
  });
});
