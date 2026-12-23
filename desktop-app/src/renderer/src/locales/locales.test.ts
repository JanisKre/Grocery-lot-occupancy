import { SCENE_HINTS, SCENE_OPINIONS } from "@shared/scene-quality";
import { describe, expect, it } from "vitest";
import { ERROR_CODES } from "@shared/errors";
import { COLUMN_HINTS, IMPORT_FIELDS } from "@shared/import-fields";
import { SCENE_EXCLUSION_REASONS, SCENE_STATUSES } from "@shared/image-series";
import {
  AnnouncementStatusSchema,
  ESTIMATE_GAPS,
  ESTIMATE_LIMITS,
  FILL_BASES,
  PLACEBO_SHIFTS,
  REGIONS,
  EXCLUSION_REASONS,
  ImportIssueSchema,
  JobSkipReasonSchema,
  LIMITATIONS,
  LINK_OUTCOMES,
  OUTCOME_FILE_PROBLEMS,
  PriceFileProblemSchema,
  RETURN_MISSING_REASONS,
  RETURN_WINDOWS,
  SEGMENTS,
  SharedLotSignSchema,
} from "@shared/types";
import de from "./de.json";
import en from "./en.json";
import fr from "./fr.json";

function flatten(tree: object, prefix = ""): Map<string, string> {
  return new Map(
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === "string"
        ? [[prefix + key, value] as [string, string]]
        : [...flatten(value as object, `${prefix}${key}.`)],
    ),
  );
}

const texts = { en: flatten(en), de: flatten(de), fr: flatten(fr) };
const keys = new Set(
  [...texts.en.keys()].flatMap((key) => [
    key,
    key.replace(/_(one|other)$/, ""),
  ]),
);
const placeholders = (text: string): string[] =>
  [...new Set(text.match(/\{\{\w+\}\}/g) ?? [])].sort();

const sources = Object.entries(
  import.meta.glob<string>("../**/*.{ts,tsx}", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
).filter(([path]) => !path.includes(".test."));

describe("locales", () => {
  it("have the same keys, each with a text", () => {
    for (const language of ["de", "fr"] as const) {
      expect([...texts[language].keys()].sort()).toEqual(
        [...texts.en.keys()].sort(),
      );
    }
    for (const language of Object.values(texts))
      for (const [key, text] of language) expect(text.trim(), key).not.toBe("");
  });

  it("have the same placeholders", () => {
    for (const [key, text] of texts.en) {
      // "Last year" needs no number.
      if (key === "chain.rangeYears_one") continue;
      expect(placeholders(texts.de.get(key)!), key).toEqual(placeholders(text));
      expect(placeholders(texts.fr.get(key)!), key).toEqual(placeholders(text));
    }
  });

  it("have every key the source names", () => {
    const groups = new Set([...keys].map((key) => key.split(".")[0]));
    const missing = sources.flatMap(([path, source]) =>
      [...source.matchAll(/"([a-zA-Z]+(?:\.[\w-]+)+)"/g)]
        .map((match) => match[1])
        .filter((key) => groups.has(key.split(".")[0]) && !keys.has(key))
        .map((key) => `${path}: ${key}`),
    );
    expect(missing).toEqual([]);
  });

  it("explain every value of the main process that is shown", () => {
    const families: Record<string, readonly string[]> = {
      errors: ERROR_CODES,
      "file.issue": ImportIssueSchema.shape.code.options,
      "file.severity": ImportIssueSchema.shape.severity.options,
      "file.columnHint": COLUMN_HINTS,
      "file.field": IMPORT_FIELDS,
      "jobs.skipped": JobSkipReasonSchema.options,
      // A counted image says whether it is used instead of "done".
      "series.status": SCENE_STATUSES.filter((status) => status !== "done"),
      "lot.sharedSign": SharedLotSignSchema.options,
      "review.reason": SCENE_EXCLUSION_REASONS,
      "review.hint": SCENE_HINTS,
      "review.opinion.verdict": SCENE_OPINIONS,
      exclusion: EXCLUSION_REASONS,
      limitation: LIMITATIONS,
      segment: SEGMENTS,
      "analysis.window": RETURN_WINDOWS,
      "analysis.returnMissing": RETURN_MISSING_REASONS,
      "analysis.announcement": AnnouncementStatusSchema.options,
      "prices.problem": PriceFileProblemSchema.options,
      "outcomes.problem": OUTCOME_FILE_PROBLEMS,
      "outcomes.outcome": LINK_OUTCOMES,
      "outcomes.unit": LINK_OUTCOMES,
      "outcomes.none": LINK_OUTCOMES,
      "measure.option": FILL_BASES,
      "measure.help": FILL_BASES,
      "measure.off": FILL_BASES.filter((basis) => basis !== "fill"),
      "measure.basis": FILL_BASES.filter((basis) => basis !== "fill"),
      "measure.verdict": FILL_BASES.filter((basis) => basis !== "fill"),
      "checks.shift": PLACEBO_SHIFTS,
      "checks.shiftExpect": PLACEBO_SHIFTS,
      "regions.name": REGIONS,
      limit: ESTIMATE_LIMITS,
      "analysis.verdict.limit": ESTIMATE_LIMITS,
      leftOut: ESTIMATE_GAPS.filter((gap) => gap !== "window-not-tested"),
    };
    for (const [prefix, values] of Object.entries(families))
      for (const value of values)
        expect([...keys], `${prefix}.${value}`).toContain(`${prefix}.${value}`);
  });

  it("give no advice and claim no proof", () => {
    const banned =
      /\b(buy|sell|significant|p-value|kaufen|verkaufen|signifikant|acheter|vendre|significatif)\b/i;
    for (const language of Object.values(texts))
      for (const [key, text] of language) expect(text, key).not.toMatch(banned);
  });
});
