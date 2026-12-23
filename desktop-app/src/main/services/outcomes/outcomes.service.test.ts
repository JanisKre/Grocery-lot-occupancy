import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  countedImage,
  lotAround,
  storeInput,
  TEST_MODEL,
  testProfile,
} from "../profile.test-setup";

vi.mock("electron", () => ({
  app: {
    getPath: () => testProfile,
    getAppPath: () => process.cwd(),
    getVersion: () => "9.9.9",
    getLocale: () => "en",
    isPackaged: false,
  },
  utilityProcess: {},
}));
vi.mock("../imagery/detection.service", () => ({
  activeModelId: () => TEST_MODEL,
  isCustomDetector: () => false,
  sweepVehicles: vi.fn(),
}));

import { listStudyEvents } from "../../db/study.repo";
import { openHeldOut } from "../analysis/analysis.service";
import {
  createExample,
  createWatchlist,
  updateStore,
} from "../watchlists/watchlists.service";
import { readOutcomeFile } from "./outcome-file";
import {
  importOutcomes,
  outcomeLinksOf,
  outcomeStatus,
  previewOutcomes,
  removeOutcomes,
} from "./outcomes.service";

// Every figure below is invented.

const HEADER = "ticker,period_end,measure,value,accession,downloaded_on";
const row = (end: string, measure: string, value: string): string =>
  `KR,${end},${measure},${value},0000000000-24-000001,2026-12-01`;
const file = (...rows: string[]): string => [HEADER, ...rows].join("\n");
// Kroger's quarter ends in the bundled list.
const IN_SAMPLE = "2024-08-17";
const HELD_OUT = "2025-05-24";

const QUERY = { knowledge: "hindsight", includeHeldOut: false } as const;

function krogerWithImages(): string {
  const { id, stores } = createWatchlist("Ohio", [storeInput()]);
  const [store] = stores;
  updateStore(
    { watchlistId: id, storeId: store.id },
    { lot: { polygon: lotAround(store.lat, store.lon) }, ownLot: true },
  );
  for (const [day, count] of [
    ["2023-07-10", 20],
    ["2024-07-10", 25],
    ["2025-04-10", 31],
  ] as const)
    countedImage({ watchlistId: id, storeId: store.id }, store, day, count);
  return id;
}

beforeEach(() => removeOutcomes(null));

describe("reading a file of reported figures", () => {
  // The same cases as research/outcomes/tests/test_outcomes.py.
  const cases = JSON.parse(
    readFileSync(
      join(process.cwd(), "../research/outcomes/tests/outcome_cases.json"),
      "utf-8",
    ),
  ) as {
    today: string;
    periods: Record<string, string[]>;
    header: string;
    valid: string[];
    invalid: [string, string][];
  };
  const read = (...rows: string[]): ReturnType<typeof readOutcomeFile> =>
    readOutcomeFile(
      [cases.header, ...rows].join("\n"),
      new Map(Object.entries(cases.periods)),
      cases.today,
    );

  it("takes what the research script takes", () => {
    const { preview, rows } = read(...cases.valid);
    expect(preview).toMatchObject({ problems: [], values: 3, chains: 2 });
    expect(rows.map((r) => r.value)).toEqual([1.5, -0.4, 0.75]);
  });

  it.each(cases.invalid)("refuses %s", (bad, code) => {
    const { preview, rows } = read(cases.valid[0], bad);
    expect(preview.problems).toEqual([{ code, row: 3, rows: 1 }]);
    expect(rows).toEqual([]);
  });

  it("refuses duplicates, missing columns and empty files", () => {
    const codes = (r: ReturnType<typeof read>): string[] =>
      r.preview.problems.map((p) => p.code);
    expect(codes(read(cases.valid[0], cases.valid[0]))).toEqual(["duplicate"]);
    expect(codes(read())).toEqual(["no-rows"]);
    expect(previewOutcomes("a,b\n1,2").problems[0].code).toBe("missing-column");
    expect(previewOutcomes("").problems[0].code).toBe("missing-column");
  });
});

describe("stored figures", () => {
  it("keep file, day and hash, and are replaced as a series", () => {
    const [info] = importOutcomes({
      content: file(
        row(IN_SAMPLE, "transactions", "1.5"),
        row(HELD_OUT, "transactions", "2.5"),
      ),
      fileName: "kroger.csv",
    });
    expect(info).toMatchObject({
      ticker: "KR",
      measure: "transactions",
      source: "file",
      sourceName: "kroger.csv",
      values: 2,
      heldOut: 1,
    });
    expect(info.hash).toHaveLength(64);
    importOutcomes({
      content: file(row(IN_SAMPLE, "transactions", "1")),
      fileName: "new.csv",
    });
    expect(outcomeStatus()).toMatchObject([
      { sourceName: "new.csv", values: 1 },
    ]);
    removeOutcomes("KR");
    expect(outcomeStatus()).toEqual([]);
  });

  it("are not stored when one row is wrong", () => {
    expect(() =>
      importOutcomes({
        content: file(
          row(IN_SAMPLE, "transactions", "1.5"),
          row(IN_SAMPLE, "comparable_sales", "x"),
        ),
        fileName: "bad.csv",
      }),
    ).toThrow(/OUTCOME_FILE_INVALID/);
    expect(outcomeStatus()).toEqual([]);
  });
});

describe("the links of a watchlist", () => {
  it("withholds held-out figures until opened and records what was paired", async () => {
    const watchlistId = krogerWithImages();
    importOutcomes({
      content: file(
        row(IN_SAMPLE, "comparable_sales", "1.25"),
        row(HELD_OUT, "comparable_sales", "7.77"),
        row(HELD_OUT, "transactions", "8.88"),
      ),
      fileName: "kroger.csv",
    });
    const kinds = (): string[] => listStudyEvents().map((e) => e.kind);
    expect(kinds()).toEqual([]);

    const asked = await outcomeLinksOf({
      ...QUERY,
      watchlistId,
      ticker: "KR",
      includeHeldOut: true,
    });
    const text = JSON.stringify(asked);
    expect(text).toContain("1.25");
    expect(text).not.toContain("7.77");
    expect(text).not.toContain("8.88");
    expect(kinds()).toEqual(["first-pairing-sales"]);

    openHeldOut(["KR"]);
    const opened = await outcomeLinksOf({
      ...QUERY,
      watchlistId,
      ticker: "KR",
      includeHeldOut: true,
    });
    expect(JSON.stringify(opened)).toContain("7.77");
    expect(opened!.links[1].withOutcome).toBe(1);
    expect(kinds()).toContain("first-pairing-transactions");
    // Recorded once, however often it is looked at.
    const before = kinds().length;
    await outcomeLinksOf({ ...QUERY, watchlistId, ticker: null });
    expect(kinds()).toHaveLength(before);
  });

  it("gives the example invented figures and records nothing", async () => {
    const before = listStudyEvents().length;
    const { id } = createExample();
    const links = await outcomeLinksOf({
      ...QUERY,
      watchlistId: id,
      ticker: null,
    });
    expect(links).toMatchObject({ synthetic: true, scope: "pooled" });
    expect(links!.sources.every((s) => s.source === "synthetic")).toBe(true);
    expect(links!.links[0].estimate.verdict).toBe("points-to-link");
    expect(listStudyEvents()).toHaveLength(before);
  });
});
