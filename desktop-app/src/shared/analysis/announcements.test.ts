import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  announcementOf,
  filingsFor,
  tradingDayFrom,
  type Filing,
} from "./announcements";
import type { Announcement } from "../types";
import {
  addDays,
  addWeekdays,
  easter,
  easternTime,
  lastWeekday,
  nthWeekday,
  weekday,
} from "./dates";

/** Weekdays without the given holidays. */
function tradingDays(from: string, to: string, holidays: string[]): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1))
    if (weekday(day) % 6 !== 0 && !holidays.includes(day)) days.push(day);
  return days;
}

const DAYS = tradingDays("2024-01-02", "2024-12-31", [
  "2024-07-04",
  "2024-11-28",
]);
const at = (acceptedAt: string, days: readonly string[] = DAYS): Announcement =>
  announcementOf({ accession: "a", acceptedAt }, days);

describe("calendar", () => {
  it("finds the US holidays", () => {
    expect(easter(2024)).toBe("2024-03-31");
    expect(nthWeekday(2024, 11, 4, 4)).toBe("2024-11-28");
    expect(lastWeekday(2024, 5, 1)).toBe("2024-05-27");
    expect(addWeekdays("2024-03-08", 1)).toBe("2024-03-11");
    expect(addWeekdays("2024-03-11", -1)).toBe("2024-03-08");
  });
});

describe("day 0", () => {
  it("is the same day before 16:00 in New York and the next one from then", () => {
    expect(at("2024-05-15T19:59:59Z")).toMatchObject({
      easternTime: "15:59",
      afterClose: false,
      dayZero: "2024-05-15",
    });
    expect(at("2024-05-15T20:00:00Z")).toMatchObject({
      easternTime: "16:00",
      afterClose: true,
      dayZero: "2024-05-16",
    });
  });

  it("follows daylight saving time", () => {
    // 20:30 UTC is 15:30 in winter and 16:30 in summer (from 10 March 2024).
    expect(at("2024-03-08T20:30:00Z")).toMatchObject({
      easternTime: "15:30",
      dayZero: "2024-03-08",
    });
    expect(at("2024-03-11T20:30:00Z")).toMatchObject({
      easternTime: "16:30",
      dayZero: "2024-03-12",
    });
  });

  it("moves past a weekend and a holiday", () => {
    expect(at("2024-03-08T21:05:00Z").dayZero).toBe("2024-03-11");
    expect(at("2024-03-09T15:00:00Z").dayZero).toBe("2024-03-11");
    expect(at("2024-07-03T21:00:00Z").dayZero).toBe("2024-07-05");
    expect(at("2024-11-28T14:00:00Z").dayZero).toBe("2024-11-29");
  });

  it("falls back to weekdays where no prices reach, and says so", () => {
    const outside = at("2024-07-03T21:00:00Z", []);
    expect(outside.dayZero).toBe("2024-07-04");
    expect(outside.dayZeroBasis).toBe("weekdays");
    expect(at("2024-07-03T21:00:00Z").dayZeroBasis).toBe("prices");
    expect(tradingDayFrom(outside, 2, [])).toBe("2024-07-08");
  });

  it("matches the two reports checked by hand", () => {
    expect(at("2026-12-03T12:04:21Z", [])).toMatchObject({
      easternTime: "07:04",
      dayZero: "2026-12-03",
    });
    expect(at("2026-12-10T21:20:01Z", [])).toMatchObject({
      easternTime: "16:20",
      dayZero: "2026-12-11",
    });
  });
});

describe("the bundled announcements", () => {
  it("have the same New York time and side of the close as in the file", () => {
    const text = readFileSync(
      resolve(
        __dirname,
        "../../../../research/outcomes/data/announcements.csv",
      ),
      "utf8",
    );
    const rows = text.trim().split(/\r?\n/).slice(1);
    expect(rows.length).toBeGreaterThan(1_000);
    const wrong = rows.filter((line) => {
      const [utc, eastern, afterClose] = line.split(",").slice(-3);
      const { date, time } = easternTime(utc);
      return (
        `${date} ${time}` !== eastern.slice(0, 16) ||
        at(utc, []).afterClose !== (afterClose === "1")
      );
    });
    expect(wrong).toEqual([]);
  });
});

describe("filingsFor", () => {
  it("takes reports 1 to 75 days after the quarter's end, oldest first", () => {
    const filing = (acceptedAt: string): Filing => ({
      accession: acceptedAt,
      acceptedAt,
    });
    const found = filingsFor(
      [
        "2024-06-15T12:00:00Z",
        "2024-06-14T12:00:00Z",
        "2024-04-01T12:00:00Z",
        // Still 31 March in New York.
        "2024-04-01T02:00:00Z",
      ].map(filing),
      "2024-03-31",
    );
    expect(found.map((f) => f.acceptedAt)).toEqual([
      "2024-04-01T12:00:00Z",
      "2024-06-14T12:00:00Z",
    ]);
  });
});
