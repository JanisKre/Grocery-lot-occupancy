import { IMPORT_MAX_ROWS, storeHeaderScore } from "../services/io/store-import";
import { readWorkbook } from "../services/io/table-text";

/**
 * Reads an imported workbook in an Electron utilityProcess. A spreadsheet
 * is foreign input: a crafted file that makes the reader loop, run out of
 * memory or crash takes down this process, not the main process with the
 * database and every open request. One file per process; the parent kills
 * it after the answer or a timeout.
 *
 *   → { type: 'read', data: Uint8Array }
 *   ← { type: 'result', matrix: string[][] } | { type: 'error', error }
 */
const port = process.parentPort;

port.on("message", (event: { data: unknown }) => {
  const data = event.data as { type?: unknown; data?: unknown } | null;
  if (data?.type !== "read" || !(data.data instanceof Uint8Array)) return;
  readWorkbook(Buffer.from(data.data), storeHeaderScore)
    .then((matrix) => {
      // Refused here already: the rows would be copied into the main process.
      if (matrix.length > IMPORT_MAX_ROWS)
        throw new Error(`Too many rows (more than ${IMPORT_MAX_ROWS})`);
      port.postMessage({ type: "result", matrix });
    })
    .catch((err: unknown) =>
      port.postMessage({
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
});
