import { app } from "electron";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readDelimited } from "../io/table-text";

/**
 * The tables the app ships with. They live once in the repository
 * (`datasets/data`, `research/outcomes/data`); electron-builder copies them
 * to `resources/data`.
 */
const FILES = {
  stores: ["datasets/data", "retail_stores_us_all.csv"],
  storesAtp: ["datasets/data", "retail_stores_us_atp.csv"],
  firms: ["datasets/data", "firms.csv"],
  announcements: ["research/outcomes/data", "announcements.csv"],
  fiscalPeriods: ["research/outcomes/data", "fiscal_periods.csv"],
} as const;

export type DataFile = keyof typeof FILES;

function pathOf(file: DataFile): string {
  const [folder, name] = FILES[file];
  if (app.isPackaged) return join(process.resourcesPath, "data", name);
  // The app path is this package, or `out/main` when Electron was given the
  // built file (smoke and end-to-end tests).
  const paths = ["..", "../../.."].map((up) =>
    join(app.getAppPath(), up, folder, name),
  );
  return paths.find(existsSync) ?? paths[0];
}

/** Rows of a bundled table as records by column name. */
export function readDataFile(file: DataFile): Array<Record<string, string>> {
  const [header, ...rows] = readDelimited(
    readFileSync(pathOf(file), "utf8"),
    (row) => row.length,
  );
  return rows.flatMap((cells) =>
    cells.length === header.length
      ? [Object.fromEntries(header.map((name, i) => [name, cells[i]]))]
      : [],
  );
}
