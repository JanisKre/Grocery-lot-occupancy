import type { Locator, Page } from "@playwright/test";
import { choose, mainOf, openExample, openPage } from "./app";
import { expect, test } from "./test";

/**
 * The example's figures come from a fixed seed: the same on every system.
 * Those below were recomputed from its images, closes and report dates by
 * the rules of docs/share-price.md, without the app's analysis code.
 */

const result = (page: Page): Locator =>
  page.getByRole("region", { name: "Result" });

test("map: filter the stores and open one", async ({ launch }) => {
  const { page } = await launch();
  await openExample(page);
  const list = page.getByRole("complementary");
  const count = list.getByRole("status");

  await expect(count).toHaveText("451 stores");
  await choose(
    page,
    list.getByRole("combobox", { name: "Chain" }),
    "Copper Basket",
  );
  await expect(count).toHaveText("44 stores");
  await list.getByRole("searchbox").fill("copper basket 44");
  await expect(count).toHaveText("1 store");
  await list.getByRole("searchbox").fill("no such store");
  await expect(count).toHaveText("0 stores");
  await list.getByRole("searchbox").fill("");
  await choose(
    page,
    list.getByRole("combobox", { name: "Chain" }),
    "All chains",
  );
  await expect(count).toHaveText("451 stores");

  // The first click shows the store on the map, its card opens the dialog.
  await list.getByRole("button", { name: /^Northfield Market 1 / }).click();
  const card = page.getByRole("region", { name: "Northfield Market 1" });
  // 124 vehicles on 291 spaces on Oct 11, 2026.
  await expect(card).toContainText("43%");
  await card.getByRole("button", { name: "Details" }).click();

  const store = page.getByRole("dialog", { name: /Northfield Market 1/ });
  await expect(store).toContainText("about 291 spaces");
  const images = store.getByRole("table");
  // 41 images and the header.
  await expect(images.getByRole("row")).toHaveCount(42);
  // Every count is shown with its image; one left out says why.
  await images.getByRole("button", { name: "Mar 10, 2026" }).click();
  await expect(store.getByTestId("shown-image")).toContainText("Mar 10, 2026");
  await expect(images.getByRole("row", { name: /Mar 10, 2026/ })).toContainText(
    "Image has gaps over the lot",
  );
  await page.keyboard.press("Escape");
  await expect(store).toBeHidden();
});

test("occupancy: totals, chart as table, sorting and filter", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  await openPage(page, "Occupancy");
  const main = mainOf(page);
  // 17,644 images; left out are 435 on shared lots, 180 by the review, 167
  // too coarse and 150 with gaps.
  await expect(main).toContainText("16,712");
  await expect(main).toContainText("932 left out");
  await expect(main.getByRole("slider")).toHaveCount(9);

  const stores = main.getByRole("table");
  await main.getByRole("combobox", { name: "Chain" }).click();
  await page.getByRole("option", { name: "Northfield Market" }).click();
  await expect(stores.getByRole("row")).toHaveCount(47);
  const fills = async (): Promise<number[]> =>
    (
      await stores.getByRole("row").locator("td:nth-child(5)").allInnerTexts()
    ).map((text) => parseFloat(text));
  const header = stores.getByRole("columnheader", { name: "Latest fill" });
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", /ascending|descending/);
  const descending = (await header.getAttribute("aria-sort")) === "descending";
  const sorted = await fills();
  expect(sorted).toHaveLength(46);
  expect(sorted).toEqual(
    sorted.toSorted((a, b) => (descending ? b - a : a - b)),
  );

  await stores
    .getByRole("button", { name: "Northfield Market 1", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: /Northfield Market 1/ }),
  ).toBeVisible();
});

test("lots vs. price: verdict, windows, hindsight and thin quarters", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  await openPage(page, "Lots vs. price");
  const main = mainOf(page);
  await expect(page.getByTestId("exploratory")).toContainText(
    "Not investment advice",
  );
  await expect(result(page)).toContainText("no clear link");
  // The quarters to January 2017 to July 2026: the first with a year-earlier
  // image to the last that ended inside the study period (nine years of
  // four and three more). r is 0.185, the interval Fisher's.
  await expect(result(page)).toContainText("(39 quarters)");
  await expect(result(page)).toContainText("+0.18");
  await expect(result(page)).toContainText("−0.14 to +0.47");
  // The share's own move stands beside the market's, and the quarter says
  // that the result does not contain it.
  await expect(result(page)).toContainText(
    "Newest quarter (to Oct 31, 2026, not in the result)",
  );
  await expect(result(page)).toContainText(
    "share around the report −0.7% (market +1.6%)",
  );
  // Invented data have no held-out period to open.
  await expect(page.getByTestId("held-out-count")).toHaveCount(0);

  // An exploratory window shows values and says nothing about a link.
  const window = main.getByRole("combobox", { name: "Share move" });
  await choose(page, window, "After the report");
  await expect(result(page)).toContainText(
    "Values only: a link is tested only around the report.",
  );
  await expect(result(page)).not.toContainText("(39 quarters)");
  await choose(page, window, "Around the report");
  await expect(result(page)).toContainText("(39 quarters)");

  // Without hindsight, images published after the report do not count.
  await expect(page.getByTestId("hindsight-badge")).toBeVisible();
  await main.getByRole("radio", { name: "Known before" }).click();
  await expect(page.getByTestId("hindsight-badge")).toBeHidden();
  await expect(result(page)).not.toContainText("(39 quarters)");
  await main.getByRole("radio", { name: "All images" }).click();

  // A chain with few stores has no value until thin quarters are shown,
  // and even then no estimate.
  await choose(page, main.getByRole("combobox", { name: "Chain" }), /EX11/);
  await expect(result(page)).toContainText("0 of 12 quarters needed");
  const newest = main.getByRole("table").getByRole("row").nth(1);
  await expect(newest).toContainText("14 of 30 stores needed");
  await expect(newest).toContainText("Not enough data");
  await main.getByRole("button", { name: "Options" }).click();
  await page.getByRole("switch", { name: "Show thin quarters" }).click();
  await page.keyboard.press("Escape");
  await expect(newest).toContainText("+1.8 pp");
  await expect(result(page)).toContainText("0 of 12 quarters needed");
});

test("lots vs. price: all chains lead to a chain and to a quarter's images", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  await openPage(page, "Lots vs. price");
  const main = mainOf(page);
  await main.getByRole("tab", { name: "All chains" }).click();
  // Three of the twelve chains have no prices or too few stores. r is 0.280,
  // the interval from leaving out one chain at a time.
  await expect(result(page)).toContainText("(326 quarters of 9 chains)");
  await expect(result(page)).toContainText("+0.28");
  await expect(result(page)).toContainText("+0.11 to +0.43");
  await expect(main.getByRole("table").getByRole("row")).toHaveCount(13);

  // The value of a quarter can be followed down to a single image.
  await main
    .getByRole("row", { name: /EX1 Northfield/ })
    .getByRole("button", { name: "Oct 31, 2026" })
    .click();
  const quarter = page.getByRole("dialog", {
    name: "Northfield Market, quarter to Oct 31, 2026",
  });
  await expect(quarter).toContainText("+1.0 pp");
  await expect(quarter).toContainText(
    "Around the report the share fell 0.7% and did 2.4 percentage points worse than the market.",
  );
  await expect(quarter).toContainText("outside the study period");
  await quarter
    .getByRole("table")
    .getByRole("button", { name: /^Northfield Market \d+/ })
    .first()
    .click();
  await expect(
    page.getByRole("dialog", { name: /^Northfield Market \d+/ }),
  ).toBeVisible();
  // Escape leads back one step at a time.
  await page.keyboard.press("Escape");
  await expect(quarter).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(quarter).toBeHidden();

  await main.getByRole("button", { name: "EX10", exact: true }).click();
  await expect(main.getByRole("tab", { name: "One chain" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(main.getByRole("combobox", { name: "Chain" })).toContainText(
    "Millrace Tools",
  );
});

test("map: a store's lot is outlined as soon as it is selected", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Northfield Market 1 / })
    .click();
  await expect(page.locator(".leaflet-overlay-pane path")).not.toHaveCount(0);
});
