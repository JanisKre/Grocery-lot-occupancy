import { mainOf, openExample, openPage } from "./app";
import { answerRequests, installDetector } from "./offline";
import { expect, test } from "./test";

test("a fresh start asks the app's question and offers three ways on", async ({
  launch,
}) => {
  const { page } = await launch();

  // Both pages of an empty app say what it is for and what to do next.
  for (const name of ["Result", "Stores"] as const) {
    await openPage(page, name);
    const main = mainOf(page);
    await expect(
      main.getByRole("heading", {
        name: "Fuller parking lots, rising share?",
      }),
    ).toBeVisible();
    await expect(
      main
        .getByRole("list", { name: "How the answer comes about" })
        .getByRole("listitem"),
    ).toHaveText([
      /Dated images of the lots/,
      /The app counts the cars/,
      /Fuller than a year ago\?/,
      /What does the share do then\?/,
    ]);
    // One main button; the example needs nothing to be set up.
    await expect(main.getByRole("button")).toHaveText([
      "See the example",
      "Choose real stores",
      "Or try 30 Walmart stores",
    ]);
    await expect(main).toContainText("Not investment advice");
  }
  expect(await page.evaluate(() => window.api.listWatchlists())).toEqual([]);
  expect(
    await page.evaluate(() =>
      ["require", "process"].filter((k) => k in window),
    ),
  ).toEqual([]);

  // A double click opens the example once.
  await openPage(page, "Result");
  await mainOf(page)
    .getByRole("button", { name: "See the example" })
    .dblclick();
  await expect(page.getByTestId("example-bar")).toBeVisible();
  await openPage(page, "Stores");
  await mainOf(page)
    .getByRole("button", { name: "Back to all stores" })
    .click();
  await expect(
    mainOf(page)
      .getByRole("status")
      .filter({ hasText: "451 of 451 stores counted" }),
  ).toBeVisible();
  const lists = await page.evaluate(() => window.api.listWatchlists());
  expect(lists).toHaveLength(1);
  expect(lists[0].synthetic).toBe(true);
  // The way from the example to real stores is on every page.
  await page
    .getByTestId("example-bar")
    .getByRole("button", { name: "Start with real stores" })
    .click();
  await expect(page.getByRole("dialog", { name: "Add stores" })).toBeVisible();
});

test("the Walmart trial adds 30 stores and analyses them at once", async ({
  launch,
  folder,
}) => {
  installDetector(folder);
  const { app, page } = await launch({ userData: folder });
  await answerRequests(app);
  await mainOf(page)
    .getByRole("button", { name: "Or try 30 Walmart stores" })
    .click();
  await expect(page.getByTestId("question")).toContainText("Walmart");
  const bar = page.getByTestId("job-bar");
  await expect(bar).toContainText(/Store \d+ of 30/);
  // It can be stopped, and what is done stays.
  await expect
    .poll(async () =>
      page.evaluate(async () => (await window.api.listJobs())[0].done),
    )
    .toBeGreaterThan(0);
  await bar.getByRole("button", { name: "Stop" }).click();
  await expect(
    page.getByText("Counting stopped; what is done stays"),
  ).toBeVisible();
  await expect(bar).toBeHidden();
  const { stores, counted } = await page.evaluate(async () => {
    const [{ id }] = await window.api.listWatchlists();
    const rows = await window.api.storeOccupancy({ watchlistId: id });
    return {
      stores: rows.length,
      counted: rows.filter((row) => row.counted > 0).length,
    };
  });
  expect(stores).toBe(30);
  expect(counted).toBeGreaterThan(0);
  await expect(
    mainOf(page).getByRole("button", { name: /count/i }).first(),
  ).toBeEnabled();
});

test("data, settings and theme survive a restart", async ({
  launch,
  folder,
}) => {
  const userData = folder;
  const first = await launch({ userData });
  await openExample(first.page);
  const lists = await first.page.evaluate(() => window.api.listWatchlists());

  await openPage(first.page, "Settings");
  await first.page.getByRole("combobox", { name: "Language" }).click();
  await first.page.getByRole("option", { name: "Deutsch" }).click();
  await expect(first.page.locator("html")).toHaveAttribute("lang", "de");
  await first.page.getByRole("combobox", { name: "Darstellung" }).click();
  await first.page.getByRole("option", { name: "Dunkel" }).click();
  await expect(first.page.locator("html")).toHaveClass(/dark/);
  await first.close();

  const { page } = await launch({ userData, language: null });
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator("html")).toHaveClass(/dark/);
  // The watchlist is still open, not only stored.
  await expect(page.getByTestId("example-bar")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /451 Filialen/ }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.api.listWatchlists())).toEqual(lists);
});

test("addresses of the former pages lead to the new ones", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  for (const [former, now] of [
    ["#/occupancy", "#/stores"],
    ["#/share-price", "#/"],
  ]) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, former);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe(now);
  }
});
