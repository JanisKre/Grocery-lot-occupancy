import { clipboard } from "electron";
import { IPC } from "@shared/ipc-channels";
import { exportReplication } from "../../services/export/replication.service";
import { exportReport } from "../../services/export/report.service";
import { exportTable } from "../../services/export/table-export.service";
import { captureView } from "../../services/export/view-capture.service";
import { showExportInFolder } from "../../services/io/exported-files";
import { handle, mainWindow } from "../handle";

/** What leaves the app: tables, pictures, text for the clipboard. */
export function registerExportHandlers(): void {
  handle(IPC.exportTable, (request) => exportTable(mainWindow(), request));
  handle(IPC.exportReplication, (request) =>
    exportReplication(mainWindow(), request),
  );
  handle(IPC.exportReport, (request) => exportReport(mainWindow(), request));
  handle(IPC.captureView, (request) => captureView(mainWindow(), request));
  handle(IPC.showExportedFile, ({ path }) => ({
    ok: showExportInFolder(path),
  }));
  handle(IPC.clipboardWriteText, ({ text }) => {
    clipboard.writeText(text);
    return { ok: true };
  });
}
