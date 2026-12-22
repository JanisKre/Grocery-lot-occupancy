import { describe, expect, it } from "vitest";
import { ERROR_CODES, appError, errorCode } from "./errors";

describe("errorCode", () => {
  it("finds every code in an error as Electron passes it on", () => {
    for (const code of ERROR_CODES) {
      const { message } = appError(code, "English detail.");
      const wrapped = new Error(
        `Error invoking remote method 'x:y': Error: ${message}`,
      );
      expect(errorCode(wrapped)).toBe(code);
    }
  });

  it("is null for an unexpected error or a longer word", () => {
    expect(errorCode(new Error("boom"))).toBeNull();
    expect(errorCode(undefined)).toBeNull();
    expect(errorCode("STORE_NOT_FOUND: x")).toBeNull();
  });
});
