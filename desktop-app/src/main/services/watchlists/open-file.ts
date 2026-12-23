import { open } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { WATCHLIST_FILE_EXTENSION } from "@shared/constants";
import { appError } from "@shared/errors";
import type { Watchlist } from "@shared/types";
import {
  importWatchlistFile,
  WATCHLIST_FILE_MAX_BYTES,
} from "./watchlist-file";

/**
 * Opening a watchlist file by its path: chosen in the app's dialog, or
 * handed over by the file manager (macOS event, command line).
 */

const isWatchlistFile = (path: string): boolean =>
  extname(path).toLowerCase() === `.${WATCHLIST_FILE_EXTENSION}`;

/** The watchlist files a command line names; `args` without the program. */
export function watchlistPaths(
  args: readonly string[],
  workingDirectory: string,
): string[] {
  return args
    .filter((arg) => !arg.startsWith("-") && isWatchlistFile(arg))
    .map((arg) => resolve(workingDirectory, arg));
}

/** Checks the file and adds its watchlist as a new one. */
export async function openWatchlistPath(path: string): Promise<Watchlist> {
  const refuse = (why: string): Error =>
    appError("WATCHLIST_FILE_INVALID", why);
  if (!isWatchlistFile(path))
    throw refuse(`The file does not end in .${WATCHLIST_FILE_EXTENSION}.`);
  const unreadable = "The file could not be read.";
  // Kind, size and content come from the one open file, not from its path:
  // it cannot be swapped between the check and the reading.
  const file = await open(path, "r").catch((error: NodeJS.ErrnoException) => {
    throw error.code === "ENOENT"
      ? appError("FILE_NOT_FOUND", "There is no such file.")
      : refuse(unreadable);
  });
  let text: string;
  try {
    const info = await file.stat();
    if (!info.isFile()) throw refuse("It is a folder.");
    if (info.size > WATCHLIST_FILE_MAX_BYTES)
      throw refuse("The file is too large.");
    text = await file.readFile("utf8").catch(() => {
      throw refuse(unreadable);
    });
  } finally {
    await file.close();
  }
  return importWatchlistFile(text);
}
