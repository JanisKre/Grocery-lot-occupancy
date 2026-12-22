import { utilityProcess } from "electron";
import { join } from "node:path";
import { appError } from "@shared/errors";
import type { ColumnOverrides } from "@shared/import-fields";
import type { ImportResult } from "@shared/types";
import { storesFromRows } from "./store-import";

/**
 * XLSX import with the workbook read in its own process
 * (`xlsx-import.worker.ts`): the main process only turns the cell texts
 * into rows. A file that hangs the reader is stopped after
 * `XLSX_READ_TIMEOUT_MS`, one that needs more than `XLSX_WORKER_HEAP_MB` of
 * memory ends the worker.
 */

const XLSX_READ_TIMEOUT_MS = 60_000;
const XLSX_WORKER_HEAP_MB = 1024;

type Answer =
  { type: "result"; matrix: string[][] } | { type: "error"; error: string };

function readWorkbookIsolated(xlsx: Buffer): Promise<string[][]> {
  return new Promise((resolve, reject) => {
    const proc = utilityProcess.fork(
      join(__dirname, "xlsx-import.worker.cjs"),
      [],
      {
        serviceName: "Spreadsheet import",
        execArgv: [`--max-old-space-size=${XLSX_WORKER_HEAP_MB}`],
      },
    );
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.kill();
      fn();
    };
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error("Reading the workbook took too long; stopped.")),
        ),
      XLSX_READ_TIMEOUT_MS,
    );
    proc.on("message", (msg: Answer) => {
      if (msg.type === "result") finish(() => resolve(msg.matrix));
      else finish(() => reject(new Error(msg.error)));
    });
    proc.on("exit", (code) =>
      finish(() =>
        reject(
          new Error(`The workbook could not be read (reader exited, ${code}).`),
        ),
      ),
    );
    proc.postMessage({ type: "read", data: new Uint8Array(xlsx) });
  });
}

export async function parseStoreXlsx(
  base64: string,
  overrides?: ColumnOverrides,
): Promise<ImportResult> {
  const xlsx = Buffer.from(base64, "base64");
  const matrix = await readWorkbookIsolated(xlsx).catch((error: unknown) => {
    // The reader speaks of ZIP archives; that goes to the log only.
    console.warn("Reading a workbook failed:", error);
    throw appError(
      "IMPORT_FILE_INVALID",
      "the file is damaged or no Excel workbook.",
    );
  });
  return storesFromRows(matrix, overrides);
}
