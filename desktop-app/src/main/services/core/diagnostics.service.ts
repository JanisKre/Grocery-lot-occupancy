import { app, dialog, type BrowserWindow } from "electron";
import { statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { homedir, release } from "node:os";
import { databasePath, getDb } from "../../db/database";
import { cacheDatabasePath, getCacheDb } from "../../db/cache-database";
import { activeModelId } from "../imagery/detection.service";
import {
  buildDiagnosticsReport,
  diagnosticsFileName,
  DIAGNOSTICS_LOG_BYTES,
} from "./diagnostics-report";
import { readRecentLog } from "./log.service";
import { getSettings } from "./settings.service";

/** Record counts per table; null where a table cannot be read. */
function dataCounts(): Record<string, number | null> {
  const tables = [
    ["watchlists", getDb],
    ["stores", getDb],
    ["scenes", getDb],
    ["prices", getDb],
    ["conversations", getDb],
    ["api_cache", getCacheDb],
    ["tile_cache", getCacheDb],
  ] as const;
  const counts: Record<string, number | null> = {};
  for (const [table, database] of tables) {
    try {
      const row = database()
        .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
        .get() as { n: number };
      counts[table] = row.n;
    } catch {
      counts[table] = null;
    }
  }
  try {
    counts["cacheDatabaseBytes"] = statSync(cacheDatabasePath()).size;
  } catch {
    counts["cacheDatabaseBytes"] = null;
  }
  try {
    counts["databaseBytes"] = statSync(databasePath()).size;
  } catch {
    counts["databaseBytes"] = null;
  }
  return counts;
}

/** Asks for a target file and writes the diagnostics report there. */
export async function exportDiagnostics(
  win: BrowserWindow | null,
): Promise<string | null> {
  const now = new Date();
  const options = {
    title: "Export Diagnostics",
    defaultPath: diagnosticsFileName(now),
    filters: [{ name: "JSON", extensions: ["json"] }],
  };
  const { canceled, filePath } = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return null;

  const report = buildDiagnosticsReport({
    generatedAt: now,
    app: {
      name: app.getName(),
      version: app.getVersion(),
      packaged: app.isPackaged,
    },
    runtime: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      v8: process.versions.v8,
    },
    os: {
      platform: process.platform,
      arch: process.arch,
      release: release(),
      locale: app.getLocale(),
    },
    settings: getSettings(),
    data: dataCounts(),
    detectionModelInstalled: activeModelId() != null,
    log: readRecentLog(DIAGNOSTICS_LOG_BYTES),
    homeDir: homedir(),
  });
  await writeFile(filePath, JSON.stringify(report, null, 2), "utf-8");
  return filePath;
}
