import { describe, expect, it } from "vitest";
import type { SeriesScene } from "../image-series";
import { archived, counted } from "../image-series.test-support";
import { addMonths } from "./dates";
import { markAbsence } from "./presence";

// The lot of the test scenes has 100 spaces: a count is a fill in percent.

const store = { ticker: "KR" };
const at = (
  day: string,
  count: number,
  extra: Partial<SeriesScene> = {},
  source = "Vantor",
): SeriesScene => counted(archived(day, source), [count, count, count], extra);
const answered = (
  review: Partial<NonNullable<SeriesScene["review"]>>,
): Partial<SeriesScene> => ({
  review: { reviewedAt: "2026-12-22T10:00:00Z", ...review },
});
const FULL = [at("2018-05-10", 40), at("2019-05-10", 45), at("2020-05-10", 30)];

/** Day → mark, of the marked scenes only. */
const marks = (
  scenes: SeriesScene[],
  openedOn?: string,
): Record<string, string> =>
  Object.fromEntries(
    markAbsence({ ...store, openedOn }, scenes).flatMap((s) =>
      s.absence ? [[s.image.capturedAt!, s.absence]] : [],
    ),
  );
const MAYBE = "store-maybe-absent";

describe("near-empty images at the ends of a series", () => {
  it("are held back, all kinds of image in one order", () => {
    // As for the Costco that was a meadow in 2010; any order of the list.
    expect(
      marks([
        at("2022-05-10", 0),
        ...FULL,
        at("2012-05-10", 1, {}, "Nearmap"),
        at("2010-12-13", 0, {}, "Microsoft"),
      ]),
    ).toEqual({
      "2010-12-13": MAYBE,
      "2012-05-10": MAYBE,
      "2022-05-10": MAYBE,
    });
  });

  it("stay in between fuller ones, from 2 % on and at a quiet store", () => {
    expect(marks([...FULL, at("2019-08-10", 0)])).toEqual({});
    expect(marks([...FULL, at("2010-05-10", 2)])).toEqual({});
    const quiet = [2018, 2019, 2020].map((y) => at(`${y}-05-10`, 9));
    expect(marks([...quiet, at("2010-05-10", 0)])).toEqual({});
    // Exactly 10 % is enough to be unlike an empty lot.
    const usual = [2018, 2019, 2020].map((y) => at(`${y}-05-10`, 10));
    expect(marks([...usual, at("2010-05-10", 0)])).toEqual({
      "2010-05-10": MAYBE,
    });
  });

  it("are held back as well when there is little to compare with", () => {
    const quiet = [at("2018-05-10", 5), at("2019-05-10", 5)];
    expect(marks([at("2010-05-10", 0), ...quiet])).toEqual({
      "2010-05-10": MAYBE,
    });
    expect(marks([at("2010-05-10", 0), at("2011-05-10", 1)])).toEqual({
      "2010-05-10": MAYBE,
      "2011-05-10": MAYBE,
    });
  });

  it("are judged by the images that may be used, and only those", () => {
    const coarse = at("2009-05-10", 60);
    coarse.image.resolutionM = 0.5;
    // Neither ends the run at the start nor is marked itself.
    expect(marks([coarse, at("2010-05-10", 0), ...FULL])).toEqual({
      "2010-05-10": MAYBE,
    });
    // A full lot on the same day shows that the store was there.
    const twice = at("2010-05-10", 40, {}, "Nearmap");
    expect(marks([at("2010-05-10", 0), twice, ...FULL])).toEqual({});
  });
});

describe("the user's answer", () => {
  const run = [2010, 2012, 2014].map((y) => `${y}-05-10`);
  const withAnswer = (
    day: string,
    review: Partial<NonNullable<SeriesScene["review"]>>,
  ): SeriesScene[] => [
    ...run.map((d) => at(d, 0, d === day ? answered(review) : {})),
    ...FULL,
  ];

  it("that the store was there brings in this image and the newer ones", () => {
    expect(marks(withAnswer(run[1], { storePresent: true }))).toEqual({
      [run[0]]: MAYBE,
    });
  });

  it("that it was not there yet holds for the older ones", () => {
    expect(marks(withAnswer(run[1], { excluded: "not-open-yet" }))).toEqual({
      [run[0]]: "store-absent",
      [run[1]]: "store-absent",
      [run[2]]: MAYBE,
    });
  });

  it("that it closed for good holds for the newer ones", () => {
    const scenes = [
      ...FULL,
      at("2021-05-10", 0, answered({ excluded: "closed-down" })),
      // Another shop took the lot over.
      at("2023-05-10", 50),
    ];
    expect(marks(scenes)).toEqual({
      "2021-05-10": "store-absent",
      "2023-05-10": "store-absent",
    });
  });
});

describe("an opening date on the map", () => {
  it("leaves out what is older, and 13 months after it", () => {
    const scenes = [
      at("2017-05-10", 20),
      at("2018-05-10", 20),
      at("2019-06-13", 20),
      at("2019-06-14", 20),
    ];
    expect(marks(scenes, "2018-05-14")).toEqual({
      "2017-05-10": "store-absent",
      "2018-05-10": "store-absent",
      "2019-06-13": "new-store",
    });
    // Only the month or the year is known: from its last day on.
    expect(marks(scenes, "2018-05")).toEqual({
      "2017-05-10": "store-absent",
      "2019-06-13": "new-store",
      "2019-06-14": "new-store",
      "2018-05-10": "new-store",
    });
    expect(marks([at("2020-01-30", 20), at("2020-01-31", 20)], "2018")).toEqual(
      { "2020-01-30": "new-store" },
    );
  });

  it("gives way to an image on which the user saw the store before", () => {
    const seen = at("2015-05-10", 0, answered({ storePresent: true }));
    expect(marks([seen, ...FULL], "2018-05-14")).toEqual({});
  });
});

describe("addMonths", () => {
  it("keeps to the end of a shorter month", () => {
    expect(addMonths("2018-01-31", 13)).toBe("2019-02-28");
    expect(addMonths("2018-12-15", 1)).toBe("2019-01-15");
  });
});
