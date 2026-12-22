import { afterEach, describe, expect, it } from "vitest";
import i18n from "@renderer/i18n";
import {
  captureDate,
  isoDate,
  MISSING,
  num,
  percent,
  points,
  signed,
  signedPercent,
} from "./format";

const space = (text: string): string => text.replace(/[\u00a0\u202f]/g, " ");

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("numbers", () => {
  it("shows a dash for a missing value, never a zero", () => {
    for (const f of [num, percent, points, signed, signedPercent])
      expect(f(null)).toBe(MISSING);
    expect(points(0)).toBe("0.0\u00a0pp");
  });

  it("writes signs and units per language", async () => {
    expect(points(2.34)).toBe("+2.3\u00a0pp");
    expect(points(-2.34)).toBe("\u22122.3\u00a0pp");
    expect(signedPercent(1.25, 2)).toBe("+1.25%");
    expect(percent(54.4)).toBe("54%");
    await i18n.changeLanguage("de");
    expect(points(2.34)).toBe("+2,3\u00a0PP");
    expect(space(percent(112))).toBe("112 %");
  });
});

describe("dates", () => {
  it("keeps a calendar day in every time zone", async () => {
    expect(isoDate("2026-01-01")).toBe("Jan 1, 2026");
    await i18n.changeLanguage("de");
    expect(isoDate("2026-01-01")).toBe("01.01.2026");
  });

  it("is only as exact as the capture date is known", () => {
    expect(captureDate("2018-07-01", "month")).toBe("Jul 2018");
    expect(captureDate("2018-01-01", "year")).toBe("2018");
    expect(captureDate("2018-07-14")).toBe("Jul 14, 2018");
    expect(captureDate(null)).toBe(MISSING);
  });
});
