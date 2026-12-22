import { describe, expect, it } from "vitest";
import type { ReturnMissingReason } from "../types";
import { announcementOf } from "./announcements";
import { addDays, weekday } from "./dates";
import {
  tradingDaysOf,
  windowReturn,
  windowStart,
  type PriceSeries,
  type ReturnInput,
} from "./returns";

function series(
  rows: Array<[string, number]>,
  extra: Partial<PriceSeries> = {},
): PriceSeries {
  return {
    symbol: "AAA",
    adjusted: true,
    dates: rows.map(([day]) => day),
    closes: rows.map(([, close]) => close),
    ...extra,
  };
}

/** A close on every weekday, rising by 0.1 % a day. */
function steady(from: string, to: string, growth = 0.001): PriceSeries {
  const rows: Array<[string, number]> = [];
  let close = 100;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (weekday(day) % 6 === 0) continue;
    rows.push([day, close]);
    close *= 1 + growth;
  }
  return series(rows);
}

const without = (s: PriceSeries, day: string): PriceSeries =>
  series(
    s.dates.flatMap((d, i): Array<[string, number]> =>
      d === day ? [] : [[d, s.closes[i]]],
    ),
  );

function input(
  firm: PriceSeries | null,
  market: PriceSeries | null,
  extra: Partial<ReturnInput> & { acceptedAt?: string } = {},
): ReturnInput {
  const { acceptedAt = "2024-03-08T21:05:00Z", ...rest } = extra;
  const days = tradingDaysOf(firm, market);
  return {
    firm,
    market,
    tradingDays: days,
    previousEnd: "2023-10-31",
    periodEnd: "2024-01-31",
    announcement: announcementOf({ accession: "a", acceptedAt }, days),
    nextDayZero: null,
    delistedIn: null,
    today: "2026-12-22",
    ...rest,
  };
}

describe("reference vector B", () => {
  const firm = series([
    ["2024-03-07", 50],
    ["2024-03-08", 50.5],
    ["2024-03-11", 53.53],
    ["2024-03-12", 52.9947],
  ]);
  const market = series([
    ["2024-03-07", 4000],
    ["2024-03-08", 4020],
    ["2024-03-11", 4000],
    ["2024-03-12", 4040],
  ]);

  it("gives the abnormal return of the three days", () => {
    const given = input(firm, market);
    expect(given.announcement!.dayZero).toBe("2024-03-11");
    const measured = windowReturn("announcement", given);
    expect(measured.own).toBeCloseTo(6, 4);
    expect(measured.value).toBeCloseTo(4.9975, 4);
    expect(measured).toMatchObject({
      marketAdjusted: true,
      from: "2024-03-08",
      to: "2024-03-12",
      reason: null,
    });
  });

  it("is the share's own return, marked so, without a market series", () => {
    const measured = windowReturn("announcement", input(firm, null));
    expect(measured.value).toBeCloseTo(6, 4);
    expect(measured.marketAdjusted).toBe(false);
  });

  it("gives the return over the quarter", () => {
    const given = {
      ...input(
        series([
          ["2024-01-01", 48],
          ["2024-03-29", 52.8],
        ]),
        series([
          ["2024-01-01", 4000],
          ["2024-03-29", 4100],
        ]),
      ),
      previousEnd: "2024-01-01",
      periodEnd: "2024-03-31",
    };
    const measured = windowReturn("quarter", given);
    expect(measured.own).toBeCloseTo(10, 4);
    expect(measured.value).toBeCloseTo(7.5, 4);
  });
});

describe("windows", () => {
  const firm = steady("2023-06-01", "2024-12-31");
  const market = steady("2023-06-01", "2024-12-31", 0);

  it("run up to two trading days before the report", () => {
    expect(windowReturn("runup", input(firm, market))).toMatchObject({
      from: "2024-02-01",
      to: "2024-03-07",
      reason: null,
    });
  });

  it("drift from +2 to +60 and say when the next report falls inside", () => {
    const measured = windowReturn("drift", input(firm, market));
    expect(measured).toMatchObject({
      from: "2024-03-13",
      nextReportInside: false,
    });
    expect(measured.value).toBeCloseTo(5.9, 6); // 59 days of 0.1 %
    expect(
      windowReturn("drift", input(firm, market, { nextDayZero: "2024-05-30" }))
        .nextReportInside,
    ).toBe(true);
  });

  it("have no run-up when the report comes at once", () => {
    const early = input(firm, market, { acceptedAt: "2024-02-02T12:00:00Z" });
    expect(windowReturn("runup", early).reason).toBe("window-empty");
  });

  it("start on the day before which an image must have been public", () => {
    const given = input(firm, market);
    const start = (w: Parameters<typeof windowStart>[0]): string | null =>
      windowStart(w, given, market.dates);
    expect(start("announcement")).toBe("2024-03-08");
    expect(start("drift")).toBe("2024-03-13");
    expect(start("runup")).toBe("2024-02-01");
    expect(
      windowStart("runup", { ...given, announcement: null }, market.dates),
    ).toBeNull();
  });
});

describe("a return that cannot be given is missing, never 0", () => {
  const firm = steady("2023-06-01", "2024-12-31");
  const market = steady("2023-06-01", "2024-12-31", 0);
  const reason = (given: ReturnInput): ReturnMissingReason | null => {
    const measured = windowReturn("announcement", given);
    expect(measured.value).toBeNull();
    expect(measured.own).toBeNull();
    return measured.reason;
  };

  it("without prices or a report", () => {
    expect(reason(input(null, market))).toBe("no-prices");
    expect(reason(input(series([]), market))).toBe("no-prices");
    expect(reason(input(firm, market, { announcement: null }))).toBe(
      "no-announcement",
    );
  });

  it("with a gap in one of the series", () => {
    expect(reason(input(without(firm, "2024-03-11"), market))).toBe(
      "missing-price",
    );
    const short = steady("2023-06-01", "2024-03-11", 0);
    expect(reason(input(firm, short))).toBe("missing-market-price");
  });

  it("when the share was not traded", () => {
    expect(reason(input(steady("2023-06-01", "2024-12-31", 0), market))).toBe(
      "stale-price",
    );
  });

  it("on a day the share traded and the market series lacks", () => {
    expect(reason(input(firm, without(market, "2024-03-11")))).toBe(
      "missing-market-price",
    );
    expect(reason(input(firm, without(market, "2024-03-12")))).toBe(
      "missing-market-price",
    );
  });

  it("on a trading day no series has a price for", () => {
    // The report came after the close of 8 March, so day 0 is the 11th.
    const gap = without(firm, "2024-03-11");
    const given = input(gap, null);
    expect(given.announcement!.dayZero).toBe("2024-03-11");
    expect(reason(given)).toBe("missing-price");
    expect(reason(input(gap, without(market, "2024-03-11")))).toBe(
      "missing-price",
    );
  });

  it("but not on a day the exchange was closed", () => {
    // Good Friday, 29 March 2024.
    const given = input(without(firm, "2024-03-29"), null, {
      acceptedAt: "2024-03-28T21:05:00Z",
    });
    expect(given.announcement!.dayZero).toBe("2024-04-01");
    expect(windowReturn("announcement", given).reason).toBeNull();
  });

  it("when a week or more lies between two prices", () => {
    // Before 2015 the exchange's calendar is not known.
    const halted = (s: PriceSeries): PriceSeries =>
      series(
        s.dates.flatMap((d, i): Array<[string, number]> =>
          d > "2013-03-08" && d < "2013-03-18" ? [] : [[d, s.closes[i]]],
        ),
      );
    const old = halted(steady("2012-06-01", "2013-12-31"));
    expect(
      reason(input(old, null, { acceptedAt: "2013-03-08T21:05:00Z" })),
    ).toBe("trading-gap");
  });

  it("for a jump above 25 % until that very day is confirmed", () => {
    const split = (extra: Partial<PriceSeries>): PriceSeries => ({
      ...firm,
      closes: firm.closes.map((c, i) =>
        firm.dates[i] >= "2024-03-11" ? c / 2 : c,
      ),
      ...extra,
    });
    const confirmed = (day: string): Partial<PriceSeries> => ({
      confirmedJumps: new Set([day]),
    });
    // Whatever was said about adjustment.
    for (const adjusted of [true, false])
      expect(reason(input(split({ adjusted }), market))).toBe("possible-split");
    expect(reason(input(split(confirmed("2024-03-12")), market))).toBe(
      "possible-split",
    );
    const jumped = split(confirmed("2024-03-11"));
    expect(
      windowReturn("announcement", input(jumped, market)).value,
    ).toBeLessThan(-40);
    expect(windowReturn("quarter", input(jumped, market)).reason).toBeNull();
    expect(reason(input(firm, split({})))).toBe("possible-split");
    expect(
      windowReturn("announcement", input({ ...firm, adjusted: false }, market))
        .dividendsIncluded,
    ).toBe(false);
  });

  it("outside the imported prices, and says on which side", () => {
    const late = steady("2024-03-11", "2024-12-31");
    expect(reason(input(late, market))).toBe("prices-start-late");
    const early = steady("2023-06-01", "2024-03-08");
    expect(reason(input(early, market))).toBe("prices-end-early");
    expect(reason(input(early, market, { delistedIn: 2024 }))).toBe("delisted");
    expect(reason(input(early, market, { today: "2024-03-11" }))).toBe(
      "window-running",
    );
  });

  it("over a quarter whose end has no price within 5 days", () => {
    const early = steady("2023-06-01", "2024-01-25");
    expect(windowReturn("quarter", input(early, market))).toMatchObject({
      value: null,
      reason: "prices-end-early",
    });
  });

  it("over a quarter unless both series have its last trading day", () => {
    const quarter = (
      own: PriceSeries,
      other: PriceSeries | null,
    ): ReturnMissingReason | null =>
      windowReturn("quarter", input(own, other)).reason;
    expect(quarter(firm, market)).toBeNull();
    expect(quarter(without(firm, "2024-01-31"), market)).toBe("missing-price");
    expect(quarter(without(firm, "2024-01-31"), null)).toBe("missing-price");
    expect(quarter(firm, without(market, "2024-01-31"))).toBe(
      "missing-market-price",
    );
  });
});
