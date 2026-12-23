import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import {
  launchApp,
  mainOf,
  openPage,
  openWatchlistFile,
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
 * The app on a watchlist of a real chain with invented counts, on the page
 * "Result", with invented closes imported if `prices` is set.
 */
export async function launchMeasured(
  launch: Launch,
  folder: string,
  { prices }: { prices: boolean },
): Promise<LaunchedApp & { userData: string }> {
  const userData = join(folder, "profile");
  mkdirSync(userData);
  const first = await launch({ userData });
  await openWatchlistFile(first, writeWatchlistFile(folder));
  await openPage(first.page, "Stores");
  await expect(mainOf(first.page).getByRole("status")).toContainText(
    `of ${STORES} stores`,
  );
  await first.close();
  countImages(userData);

  const launched = await launch({ userData });
  const { page } = launched;
  await openPage(page, "Result");
  await expect(page.getByTestId("question")).toContainText(CHAIN);
  if (prices)
    await importPrices(page, writePriceFile(folder, "invented closes.csv"));
  return { ...launched, userData };
}

/** Imports a price file from the page of a chain without prices. */
export async function importPrices(page: Page, path: string): Promise<void> {
  await mainOf(page).getByRole("button", { name: "Load prices" }).click();
  const dialog = page.getByRole("dialog", { name: "Load share prices" });
  await dialog.getByRole("button", { name: "Use a file instead" }).click();
  await dialog.locator("input[type=file]").setInputFiles(path);
  await dialog.getByRole("button", { name: "Import prices" }).click();
  await expect(dialog).toBeHidden();
}
