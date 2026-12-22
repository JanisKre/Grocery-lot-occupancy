import { z } from "zod";
import { stateCode } from "./us-address";

/**
 * Fields a column of a store list can be mapped to. The parser recognises
 * common headers on its own; a column it does not recognise can be assigned
 * by hand in the import dialog, and the file is parsed again with that
 * assignment.
 */
export const IMPORT_FIELDS = [
  "name",
  "chain",
  "banner",
  "ticker",
  /** The whole address in one column, or its parts below. */
  "address",
  "street",
  "houseNumber",
  "city",
  "state",
  "postcode",
  "lat",
  "lon",
  "notes",
] as const;
export const ImportFieldSchema = z.enum(IMPORT_FIELDS);
export type ImportField = z.infer<typeof ImportFieldSchema>;

/** What a column's values look like, computed from the file. */
export const COLUMN_HINTS = [
  "empty",
  "text",
  "number",
  "latitude",
  "longitude",
  "postcode",
  "state",
  "ticker",
] as const;
export const ColumnHintSchema = z.enum(COLUMN_HINTS);
export type ColumnHint = z.infer<typeof ColumnHintSchema>;

export const ImportColumnSchema = z.object({
  name: z.string().max(200),
  hint: ColumnHintSchema,
  /** Field the column feeds, null when the parser does not use it. */
  field: ImportFieldSchema.nullable(),
});
export type ImportColumn = z.infer<typeof ImportColumnSchema>;

/** Field → column header (exact header text) to use instead of the detection. */
export const ColumnOverridesSchema = z
  .partialRecord(ImportFieldSchema, z.string().min(1).max(200))
  .refine(
    (o) => new Set(Object.values(o)).size === Object.values(o).length,
    "A column can feed only one field",
  );
export type ColumnOverrides = z.infer<typeof ColumnOverridesSchema>;

/** Share of non-empty cells that must match a hint. */
const HINT_SHARE = 0.8;

/**
 * Type hint of a column from up to the first 200 non-empty values. Pure and
 * deterministic; the coordinate ranges are those of the United States.
 */
export function columnHint(values: string[]): ColumnHint {
  const cells = values
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, 200);
  if (cells.length === 0) return "empty";
  const share = (test: (v: string) => boolean): number =>
    cells.filter(test).length / cells.length;
  if (share((v) => /^\d{5}(-\d{4})?$/.test(v)) >= HINT_SHARE) return "postcode";
  if (share((v) => v.length === 2 && stateCode(v) != null) >= HINT_SHARE)
    return "state";
  const isNumber = (v: string): boolean =>
    v !== "" && Number.isFinite(Number(v.replace(/,/g, "")));
  if (share(isNumber) >= HINT_SHARE) {
    const numbers = cells.filter(isNumber).map((v) => Number(v));
    if (share((v) => /\.\d{3,}$/.test(v)) >= HINT_SHARE) {
      if (numbers.every((n) => n >= 17 && n <= 72)) return "latitude";
      if (numbers.every((n) => n >= -180 && n <= -64)) return "longitude";
    }
    return "number";
  }
  if (share((v) => /^[A-Z]{1,5}([.-][A-Z])?$/.test(v)) >= HINT_SHARE)
    return "ticker";
  return "text";
}
