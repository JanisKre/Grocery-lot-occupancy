import type { Locator, Page } from "@playwright/test";
import {
  answerNativeQuestions,
  choose,
  mainOf,
  openDetails,
  openPage,
} from "./app";
import { heldOutQuarters, LAST_CLOSE, QUARTERS_USED, TICKER } from "./measured";
import { expect, launchMeasured, test } from "./test";

/** What the main process hands out for the chain, asked for everything. */
async function answer(page: Page): Promise<{
  heldOut: number;
  returns: number;
  lastClose: string | null;
  quartersUsed: number;
}> {
  return page.evaluate(async (ticker) => {
    const [{ id }] = await window.api.listWatchlists();
    const chain = await window.api.analysisChain({
      watchlistId: id,
      ticker,
      window: "announcement",
      knowledge: "hindsight",
      includeHeldOut: true,
    });
    if (!chain) throw new Error("The chain has no counts");
    const { quarters, prices, row } = chain;
    const heldOut = quarters.filter((q) => q.heldOut);
    return {
      heldOut: heldOut.length,
      returns: heldOut.filter(
        (q) => q.return.value != null || q.quarterReturn.value != null,
      ).length,
      lastClose: prices?.points.at(-1)?.[0] ?? null,
      quartersUsed: row.estimate.n,
    };
  }, TICKER);
}

test("the held-out period stays closed until confirmed, and that is recorded", async ({
  launch,
  folder,
}) => {
  const { app, page, userData, close } = await launchMeasured(launch, folder, {
    prices: true,
  });
  const heldOut = heldOutQuarters();
  const main = mainOf(page);
  await openDetails(page);
  const count = page.getByTestId("held-out-count");
  const newest = main.getByRole("table").getByRole("row").nth(1);
  await expect(count).toContainText(
    `${heldOut.length} quarters from 2025 withheld`,
  );
  await expect(newest).toContainText("Held-out period");
  await expect(newest).toContainText("Withheld");

  // The window cannot get at the values either, not even by asking.
  const closed = await answer(page);
  expect(closed).toMatchObject({
    heldOut: heldOut.length,
    returns: 0,
    quartersUsed: QUARTERS_USED,
  });
  expect(String(closed.lastClose) < "2025").toBe(true);

  // Cancelling opens and records nothing.
  const opened = (): Promise<string[]> =>
    page.evaluate(async () => (await window.api.studyStatus()).opened);
  await main.getByRole("button", { name: "Show held-out quarters" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Open the held-out period?",
  });
  await expect(confirm).toContainText("the app records this");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  expect(await opened()).toEqual([]);

  // The page's question is not enough: the app asks once more itself.
  // Declined there, nothing opens, whatever the page was told.
  await answerNativeQuestions(app, false);
  await main.getByRole("button", { name: "Show held-out quarters" }).click();
  await confirm.getByRole("button", { name: "Show held-out quarters" }).click();
  await expect(confirm).toBeHidden();
  expect(await opened()).toEqual([]);
  expect(
    await page.evaluate(
      async (ticker) => (await window.api.openHeldOut([ticker])).opened,
      TICKER,
    ),
  ).toEqual([]);

  await answerNativeQuestions(app, true);
  await main.getByRole("button", { name: "Show held-out quarters" }).click();
  await confirm.getByRole("button", { name: "Show held-out quarters" }).click();
  await expect(main).toContainText("Held-out period shown");
  expect(await opened()).toEqual([TICKER]);
  // Shown, but never part of the estimate.
  const open = await answer(page);
  // The invented closes cover the quarters that ended before 2026.
  expect(open.returns).toBe(heldOut.filter((end) => end <= LAST_CLOSE).length);
  expect(open.quartersUsed).toBe(QUARTERS_USED);
  await expect(page.getByRole("region", { name: "Answer" })).toContainText(
    `(${QUARTERS_USED} quarters)`,
  );
  await close();

  // The record is permanent.
  const again = await launch({ userData });
  await openPage(again.page, "Result");
  const { events } = await again.page.evaluate(() => window.api.studyStatus());
  expect(
    events
      .filter(({ kind }) => kind === "held-out-opened")
      .map(({ tickers }) => tickers),
  ).toEqual([[TICKER]]);
});

test("a share move of 2024 that runs into 2025 is withheld as well", async ({
  launch,
  folder,
}) => {
  const { page } = await launchMeasured(launch, folder, { prices: true });
  const main = mainOf(page);
  await openDetails(page);
  const move = (quarter: string): Locator =>
    main
      .getByRole("row", { name: new RegExp(`^${quarter}`) })
      .getByRole("cell")
      .nth(5);
  // Reported on December 5, 2024: the days around it lie in 2024, but 60
  // trading days later it is March 2025.
  await expect(move("Nov 9, 2024")).toContainText(/[+−]\d+\.\d%/);
  await main.getByRole("button", { name: "How it is calculated" }).click();
  await choose(
    page,
    page.getByRole("combobox", { name: "Share move" }),
    "After the report",
  );
  await expect(move("Nov 9, 2024")).toHaveText("Withheld (held-out period)");
  // The one before, reported on September 12, ends in early December.
  await expect(move("Aug 17, 2024")).toContainText(/[+−]\d+\.\d%/);

  // Asking the main process directly does not give it away either.
  const drift = await page.evaluate(async (ticker) => {
    const [{ id }] = await window.api.listWatchlists();
    const chain = await window.api.analysisChain({
      watchlistId: id,
      ticker,
      window: "drift",
      knowledge: "hindsight",
      includeHeldOut: true,
    });
    return chain?.quarters.find(({ periodEnd }) => periodEnd === "2024-11-09")
      ?.return;
  }, TICKER);
  expect(drift).toMatchObject({ value: null, reason: "held-out" });
});
