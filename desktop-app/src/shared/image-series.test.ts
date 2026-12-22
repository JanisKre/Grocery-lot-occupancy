import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  capturePrecision,
  distinctScenes,
  edgeMarginM,
  outlineFor,
  outlineId,
  reviewIsEmpty,
  sceneBandAt,
  sceneCountAt,
  sceneFamily,
  sceneKey,
  sourceClassOf,
} from "./image-series";
import { archived, counted } from "./image-series.test-support";
import {
  customImageryCandidate,
  type ImageryCandidate,
} from "./imagery-sources";
import type { BoundaryGeometry, BoundaryPeriod } from "./types";

function square(x: number): BoundaryGeometry {
  return {
    type: "Polygon",
    coordinates: [
      [
        [x, 0],
        [x + 1, 0],
        [x + 1, 1],
        [x, 1],
        [x, 0],
      ],
    ],
  };
}

describe("scene identity", () => {
  it("files one satellite pass under one family whatever Esri calls it", () => {
    for (const name of ["Maxar", "Vantor", "DigitalGlobe", "WorldView-3"])
      expect(sceneFamily(archived("2020-05-01", name))).toBe("maxar");
    expect(sceneFamily(archived("2020-05-01", "Airbus DS"))).toBe("airbus");
  });

  it("tells US aerial sources apart", () => {
    const family = (source: string): string =>
      sceneFamily(archived("2020-05-02", source));
    expect(family("USDA FSA")).toBe("naip");
    expect(family("Vexcel")).toBe("aerial-vendor");
    expect(family("Hamilton County, OH")).toBe("survey");
    expect(family("")).toBe("unknown");
  });

  it("classes images as orthophoto or satellite, or as neither", () => {
    expect(sourceClassOf(archived("2020-05-02", "Maxar"))).toBe("satellite");
    expect(sourceClassOf(archived("2020-05-02", "USDA FSA"))).toBe(
      "orthophoto",
    );
    expect(sourceClassOf(archived("2020-05-02", "Vexcel"))).toBe("orthophoto");
    expect(sourceClassOf(archived("2020-05-02", "Microsoft"))).toBe(
      "orthophoto",
    );
    // Nobody said whether these fly or orbit.
    for (const source of ["", "New Vendor"])
      expect(sourceClassOf(archived("2020-05-02", source))).toBeNull();
    expect(sourceClassOf(customImageryCandidate(undefined, 20))).toBeNull();
  });

  it("takes an orthophoto from its name or a public survey, nothing else", () => {
    const classOf = (
      source: string,
      description: string | null,
      collection: string | null = null,
    ): ReturnType<typeof sourceClassOf> => {
      const image = archived("2020-05-02", source, { resolutionM: 0.08 });
      return sourceClassOf({
        ...image,
        esri: { ...image.esri!, description, collection },
      });
    };
    expect(classOf("Port of Long Beach", "POLB Orthos")).toBe("orthophoto");
    expect(classOf("Sanborn Map Company", "OrthoImagery2023")).toBe(
      "orthophoto",
    );
    expect(classOf("VCGI", "Vermont 2022 30cm")).toBe("orthophoto");
    expect(classOf("IGIO", null)).toBe("orthophoto");
    // A fine resolution says nothing, neither does "orthorectified".
    expect(classOf("New Vendor", "Metro 2023 6in")).toBeNull();
    expect(classOf("New Vendor", "Orthorectified scene")).toBeNull();
    // A satellite stays one whatever the product is called.
    expect(classOf("Vantor", "WV03", "Ortho Mosaic")).toBe("satellite");
    // The class is not part of the identity: stored images keep their keys.
    expect(sceneFamily(archived("2020-05-02", "VCGI"))).toBe("vcgi");
  });

  it("knows all but three of the 668 aerial images of the density sample", () => {
    const path = "../research/imagery_density/data/scenes.csv";
    const [head, ...lines] = readFileSync(path, "utf8").trim().split(/\r?\n/);
    const names = head.split(",");
    const cells = (line: string): string[] =>
      [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) =>
        m[1].replace(/^"|"$/g, ""),
      );
    const unknown = lines
      .map((line) => cells(line))
      .map((row) => Object.fromEntries(names.map((n, i) => [n, row[i]])))
      .filter(
        (row) =>
          !["maxar", "airbus"].includes(row.family) &&
          Number(row.resolution_m) <= 0.35 &&
          !row.captured_at.endsWith("-01"),
      )
      .map((row) => {
        const image = archived(row.captured_at, row.source);
        expect(sceneFamily(image)).toBe(row.family);
        const { sensor, collection } = row;
        const esri = { ...image.esri!, description: sensor, collection };
        return { row, known: sourceClassOf({ ...image, esri }) };
      });
    expect(unknown).toHaveLength(668);
    expect(
      unknown.flatMap(({ row, known }) => (known ? [] : [row.source])).sort(),
    ).toEqual(["Geophex Surveys Ltd.", "Surdex GSI", "Surdex GSI"]);
  });

  it("keys a dated image by date and family, an undated one by version", () => {
    expect(sceneKey(archived("2020-05-01"))).toBe("2020-05-01|maxar");
    expect(sceneKey(archived(null))).toBe("release:1:z20");
  });

  it("keeps the sharpest copy of a capture, in input order", () => {
    const coarse = archived("2020-05-01", "Vantor", { resolutionM: 0.5 });
    const sharp = archived("2020-05-01", "Maxar", { resolutionM: 0.3 });
    const other = archived("2019-04-01");
    expect(distinctScenes([coarse, other, sharp])).toEqual([other, sharp]);
  });

  it("dates a capture by the first version that showed this copy", () => {
    const late = archived("2020-05-01", "Vantor", {
      publishedAt: "2023-01-01",
    });
    const early = archived("2020-05-01", "Maxar", {
      publishedAt: "2021-01-01",
    });
    // An earlier but coarser copy is not the image that was counted.
    const coarse = archived("2020-05-01", "Maxar", {
      publishedAt: "2020-07-01",
      resolutionM: 0.5,
    });
    const [scene, ...rest] = distinctScenes([late, coarse, early]);
    expect(rest).toEqual([]);
    expect(scene.publishedAt).toBe("2021-01-01");
  });
});

describe("sceneCountAt", () => {
  it("reads the nearest swept threshold, the standard by default", () => {
    const s = counted(archived("2020-05-02"), [9, 6, 3]);
    expect(sceneCountAt(s)).toBe(6);
    expect(sceneCountAt(s, 0.21)).toBe(9);
    expect(sceneCountAt(s, 0.8)).toBe(3);
    expect(sceneCountAt({ ...s, counts: undefined }, 0.3)).toBeNull();
  });

  it("is not changed by a count made by hand", () => {
    const review = { handCount: 40, reviewedAt: "2026-12-08T10:00:00Z" };
    const s = counted(archived("2020-05-02"), [9, 6, 3], { review });
    expect(sceneCountAt(s)).toBe(6);
    expect(reviewIsEmpty(review)).toBe(false);
    expect(reviewIsEmpty({ note: "x" })).toBe(true);
    expect(reviewIsEmpty({ storePresent: true })).toBe(false);
  });
});

describe("outlineFor", () => {
  const current = {
    polygon: square(0),
    areaSqm: 300,
    source: "osm" as const,
  };
  const periods: BoundaryPeriod[] = [
    {
      until: "2020-01-01",
      polygon: square(10),
      areaSqm: 200,
      createdAt: "2026-12-01T00:00:00Z",
    },
    {
      until: "2015-01-01",
      polygon: square(20),
      areaSqm: 100,
      createdAt: "2026-12-01T00:00:00Z",
    },
  ];

  it("states no area for an estimated one", () => {
    const estimated = { ...current, source: "estimated" as const };
    expect(outlineFor("2024-01-01", estimated)).toEqual({
      polygon: square(0),
      outline: { kind: "estimated" },
    });
  });

  it("uses the earliest period that ends after the capture", () => {
    expect(outlineFor("2014-06-01", current, periods)).toEqual({
      polygon: square(20),
      outline: { kind: "period", until: "2015-01-01", areaSqm: 100 },
    });
    const later = outlineFor("2018-06-01", current, periods).outline;
    expect(later.until).toBe("2020-01-01");
    expect(outlineId(later)).toBe("until:2020-01-01");
  });

  it("uses today's outline from the end date on and for undated images", () => {
    expect(outlineFor("2020-01-01", current, periods)).toEqual({
      polygon: current.polygon,
      outline: { kind: "current", areaSqm: 300 },
    });
    expect(outlineFor(null, current, periods).polygon).toBe(current.polygon);
    expect(outlineFor("2018-01-01", null).outline).toEqual({ kind: "none" });
  });
});

describe("capturePrecision", () => {
  it("reads an orthophoto's first of month or year as nominal", () => {
    const survey = (date: string): ImageryCandidate =>
      archived(date, "USDA FSA");
    expect(capturePrecision(survey("2018-07-01"))).toBe("month");
    expect(capturePrecision(survey("2019-01-01"))).toBe("year");
    expect(capturePrecision(survey("2016-08-16"))).toBe("day");
    // Satellite passes carry the day, even on the first.
    expect(capturePrecision(archived("2020-07-01", "Maxar"))).toBe("day");
    expect(capturePrecision(archived(null, "Maxar"))).toBeNull();
  });
});

describe("edgeMarginM", () => {
  const withAccuracy = (accuracyM: number | null): ImageryCandidate => {
    const image = archived("2020-05-01", "Maxar");
    return { ...image, esri: { ...image.esri!, accuracyM } };
  };

  it("uses the stated accuracy within 1–10 m, 3 m without one", () => {
    expect(edgeMarginM(withAccuracy(5))).toBe(5);
    expect(edgeMarginM(withAccuracy(0.4))).toBe(1);
    expect(edgeMarginM(withAccuracy(25))).toBe(10);
    // Esri's sentinel for an unknown accuracy.
    expect(edgeMarginM(withAccuracy(99999))).toBe(3);
    expect(edgeMarginM(withAccuracy(null))).toBe(3);
  });
});

describe("sceneBandAt", () => {
  const base = counted(archived("2022-05-01"), [20, 16, 12, 9, 6], {
    thresholds: [0.1, 0.2, 0.3, 0.4, 0.5],
  });

  it("spans threshold ±0.10 inside the shrunk and grown outline", () => {
    expect(
      sceneBandAt(
        { ...base, edgeLow: [18, 14, 10, 7, 5], edgeHigh: [23, 19, 14, 11, 8] },
        0.3,
      ),
    ).toEqual({ low: 7, high: 19 });
  });

  it("falls back to the threshold band without an outline", () => {
    expect(sceneBandAt(base, 0.3)).toEqual({ low: 9, high: 16 });
    expect(sceneBandAt({ ...base, counts: undefined }, 0.3)).toBeNull();
  });
});
