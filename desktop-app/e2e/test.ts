import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import {
  answerOpenDialog,
  launchApp,
  mainOf,
  openPage,
  removeProfile,
  type LaunchedApp,
} from "./app";
import {
  CHAIN,
  countImages,
  STORES,
  writePriceFile,
  writeWatchlistFile,
} from "./measured";

export { expect };

type Launch = (
  options?: Parameters<typeof launchApp>[0],
) => Promise<LaunchedApp>;

/**
 * `launch` starts the app; every start is closed after the test, which
 * fails if a page reported an uncaught error or a console error.
 */
export const test = base.extend<{ launch: Launch; folder: string }>({
  // Asking for `folder` makes it outlive the app: Windows deletes no open file.
  launch: async ({ folder: _folder }, use) => {
    const started: LaunchedApp[] = [];
    await use(async (options) => {
      const launched = await launchApp(options);
      started.push(launched);
      return launched;
    });
    // Closing twice is harmless: a test may have restarted the app.
    for (const { close } of started) await close();
    expect(
      started.flatMap(({ errors }) => errors),
      "errors in the window",
    ).toEqual([]);
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the pattern
  folder: async ({}, use) => {
    const folder = mkdtempSync(join(tmpdir(), "glo-e2e-files-"));
    await use(folder);
    removeProfile(folder);
  },
});

/**
 * The app on a watchlist of a real chain with invented counts, on the price
 * page, with invented closes imported if `prices` is set.
 */
export async function launchMeasured(
  launch: Launch,
  folder: string,
  { prices }: { prices: boolean },
): Promise<LaunchedApp & { userData: string }> {
  const userData = join(folder, "profile");
  mkdirSync(userData);
  const first = await launch({ userData });
  await answerOpenDialog(first.app, writeWatchlistFile(folder));
  await mainOf(first.page)
    .getByRole("button", { name: "Open watchlist file" })
    .click();
  await expect(first.page.getByRole("status")).toContainText([
    `${STORES} stores`,
  ]);
  await first.close();
  countImages(userData);

  const launched = await launch({ userData });
  const { page } = launched;
  await openPage(page, "Lots vs. price");
  await expect(page.getByRole("combobox", { name: "Chain" })).toContainText(
    CHAIN,
  );
  if (prices)
    await importPrices(page, writePriceFile(folder, "invented closes.csv"));
  return { ...launched, userData };
}

/** Imports a price file from the price page of a chain without prices. */
export async function importPrices(page: Page, path: string): Promise<void> {
  await mainOf(page).getByRole("button", { name: "Import prices" }).click();
  const dialog = page.getByRole("dialog", { name: "Import share prices" });
  await dialog.locator("input[type=file]").setInputFiles(path);
  await dialog.getByRole("button", { name: "Import prices" }).click();
  await expect(dialog).toBeHidden();
}
