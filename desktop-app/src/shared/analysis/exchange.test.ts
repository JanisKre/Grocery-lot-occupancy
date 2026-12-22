import { describe, expect, it } from "vitest";
import { addDays, weekday } from "./dates";
import { lastSession, sessionsBetween } from "./exchange";

/** Weekdays of a year without trading. */
function closed(year: number): string[] {
  const open = new Set(sessionsBetween(`${year}-01-01`, `${year}-12-31`));
  const out: string[] = [];
  for (let day = `${year}-01-01`; day <= `${year}-12-31`; day = addDays(day, 1))
    if (weekday(day) % 6 !== 0 && !open.has(day)) out.push(day);
  return out;
}

describe("the exchange's trading days", () => {
  it("match the calendar the NYSE publishes for 2026 to 2028", () => {
    expect(closed(2026)).toEqual([
      "2026-01-01",
      "2026-01-19",
      "2026-02-16",
      "2026-04-03",
      "2026-05-25",
      "2026-06-19",
      "2026-07-03",
      "2026-09-07",
      "2026-11-26",
      "2026-12-25",
    ]);
    expect(closed(2027)).toEqual([
      "2027-01-01",
      "2027-01-18",
      "2027-02-15",
      "2027-03-26",
      "2027-05-31",
      "2027-06-18",
      "2027-07-05",
      "2027-09-06",
      "2027-11-25",
      "2027-12-24",
    ]);
    // New Year's Day on a Saturday is not kept.
    expect(closed(2028)).toEqual([
      "2028-01-17",
      "2028-02-21",
      "2028-04-14",
      "2028-05-29",
      "2028-06-19",
      "2028-07-04",
      "2028-09-04",
      "2028-11-23",
      "2028-12-25",
    ]);
  });

  it("leave out the two days of mourning and Juneteenth from 2022", () => {
    expect(closed(2018)).toContain("2018-12-05");
    expect(closed(2025)).toContain("2025-01-09");
    expect(closed(2021)).not.toContain("2021-06-18");
    expect(closed(2022)).toContain("2022-06-20");
  });

  it("are not known before 2015", () => {
    expect(sessionsBetween("2014-12-29", "2015-01-05")).toEqual([
      "2015-01-02",
      "2015-01-05",
    ]);
    expect(lastSession("2014-06-30")).toBeNull();
    expect(lastSession("2024-12-29")).toBe("2024-12-27");
  });
});
