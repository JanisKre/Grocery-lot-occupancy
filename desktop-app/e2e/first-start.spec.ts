import { mainOf, openExample, openPage } from "./app";
import { expect, test } from "./test";

test("a fresh start offers the example, isolated from the system", async ({
  launch,
}) => {
  const { page } = await launch();

  // Every page of an empty app leads to the same first steps.
  for (const name of ["Map", "Occupancy", "Lots vs. price"] as const) {
    await openPage(page, name);
    await expect(
      mainOf(page).getByRole("heading", { name: "How full are the lots?" }),
    ).toBeVisible();
  }
  expect(await page.evaluate(() => window.api.listWatchlists())).toEqual([]);
  expect(
    await page.evaluate(() =>
      ["require", "process"].filter((k) => k in window),
    ),
  ).toEqual([]);

  // A double click opens the example once.
  await openPage(page, "Map");
  await mainOf(page).getByRole("button", { name: "Open example" }).dblclick();
  await expect(page.getByTestId("example-bar")).toBeVisible();
  await expect(page.getByRole("status")).toContainText(["451 stores"]);
  const lists = await page.evaluate(() => window.api.listWatchlists());
  expect(lists).toHaveLength(1);
  expect(lists[0].synthetic).toBe(true);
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
  await expect(page.getByRole("status")).toContainText(["451 Filialen"]);
  expect(await page.evaluate(() => window.api.listWatchlists())).toEqual(lists);
});
