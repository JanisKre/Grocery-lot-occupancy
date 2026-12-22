import { BrowserWindow, dialog } from "electron";
import { writeFile } from "node:fs/promises";
import { rememberExport } from "./exported-files";

/** A file name without characters a file system refuses. */
export function safeFileName(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\p{Cc}/gu, "")
      .replace(/\s+/g, " ")
      .replace(/^[. ]+|[. ]+$/g, "")
      .slice(0, 100) || "export"
  );
}

/**
 * Asks where to save and writes the file; null when cancelled. The path is
 * remembered, so the window may ask to show it in its folder.
 */
export async function saveWithDialog(
  window: BrowserWindow | null,
  name: string,
  filter: { name: string; extension: string },
  data: string | Uint8Array,
): Promise<string | null> {
  const options = {
    defaultPath: `${safeFileName(name)}.${filter.extension}`,
    filters: [{ name: filter.name, extensions: [filter.extension] }],
  };
  const { canceled, filePath } = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return null;
  await writeFile(filePath, data);
  return rememberExport(filePath);
}
