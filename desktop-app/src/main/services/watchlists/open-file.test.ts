import { mkdirSync, mkdtempSync, truncateSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { storeInput, testProfile } from "../profile.test-setup";

vi.mock("electron", () => ({
  app: { getPath: () => testProfile, getAppPath: () => process.cwd() },
  utilityProcess: {},
}));

import { openWatchlistPath, watchlistPaths } from "./open-file";
import { WATCHLIST_FILE_MAX_BYTES, watchlistFile } from "./watchlist-file";
import { createWatchlist, listWatchlists } from "./watchlists.service";

describe("a command line", () => {
  it("names watchlist files, relative to where it was typed", () => {
    expect(
      watchlistPaths(
        [".", "--inspect=a.glo", "notes.txt", "ohio.glo", "/tmp/Texas.GLO"],
        "/home/me",
      ),
    ).toEqual([resolve("/home/me", "ohio.glo"), resolve("/tmp/Texas.GLO")]);
  });
});

describe("a watchlist file opened by its path", () => {
  const dir = mkdtempSync(join(testProfile, "open-"));

  it("is added as a new watchlist", async () => {
    const saved = createWatchlist("Ohio", [storeInput(0)]);
    const path = join(dir, "ohio.glo");
    writeFileSync(path, watchlistFile(saved));
    const opened = await openWatchlistPath(path);
    expect(opened).toMatchObject({
      name: "Ohio",
      stores: [{ chain: "Kroger" }],
    });
    expect(opened.id).not.toBe(saved.id);
  });

  it("is refused unless it is a readable .glo file of sensible size", async () => {
    const before = listWatchlists().length;
    writeFileSync(join(dir, "a.json"), "{}");
    writeFileSync(join(dir, "b.glo"), "{}");
    mkdirSync(join(dir, "c.glo"));
    writeFileSync(join(dir, "d.glo"), "");
    truncateSync(join(dir, "d.glo"), WATCHLIST_FILE_MAX_BYTES + 1);
    for (const name of ["a.json", "b.glo", "c.glo", "d.glo"])
      await expect(openWatchlistPath(join(dir, name))).rejects.toThrow(
        /^WATCHLIST_FILE_INVALID/,
      );
    await expect(openWatchlistPath(join(dir, "none.glo"))).rejects.toThrow(
      "FILE_NOT_FOUND: There is no such file.",
    );
    expect(listWatchlists()).toHaveLength(before);
  });
});
