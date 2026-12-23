import type { Locator, Page } from "@playwright/test";
import {
  choose,
  expectAtMostOneMainButton,
  mainOf,
  openDetails,
  openExample,
  openPage,
  showAllChains,
} from "./app";
import { expect, test } from "./test";

/**
 * The example's figures come from a fixed seed: the same on every system.
 * Those below were recomputed from its images, closes and report dates by
 * the rules of docs/share-price.md, without the app's analysis code.
 */

const answer = (page: Page): Locator =>
  page.getByRole("region", { name: "Answer" });

test("result: the answer first, then what it is made of", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  const main = mainOf(page);
  await expect(page.getByTestId("question")).toHaveText(
    "Northfield Market: fuller parking lots, rising share?",
  );
  await expect(
    answer(page).getByRole("heading", { name: "No clear link" }),
  ).toBeVisible();
  // The newest quarter: +1.00 points over 37 stores; the share −0.73 %,
  // which is 2.38 points less than the market.
  const latest = page.getByTestId("latest");
  await expect(latest).toContainText("1.0 points fuller");
  await expect(latest).toContainText("37 stores compared");
  await expect(latest).toContainText("Share −0.7%");
  await expect(latest).toContainText("2.4 points worse than the market");
  // One quarter is not the answer, and this one is not even part of it.
  await expect(latest).toContainText("outside the study period");
  // All images of the 46 stores, with those the result leaves out: 47 % is
  // the median of the stores' own medians.
  await expect(latest).toContainText("201,716 cars in 1,910 images");
  await expect(latest).toContainText("Usually 47%");

  await expect(page.getByTestId("exploratory")).toContainText(
    "Not investment advice",
  );
  await expect(answer(page)).toContainText("no clear link");
  // The quarters to January 2017 to July 2026: the first with a year-earlier
  // image to the last that ended inside the study period (nine years of
  // four and three more). r is 0.185, the interval Fisher's.
  await expect(answer(page)).toContainText("(39 quarters)");
  await openDetails(page);
  await expect(main).toContainText("+0.18");
  await expect(main).toContainText("−0.14 to +0.47");
  // Invented data have no held-out period to open.
  await expect(page.getByTestId("held-out-count")).toHaveCount(0);

  // 1,781 of the chain's images are in the result.
  const sources = main.getByRole("region", { name: "Sources and limits" });
  await expect(sources).toContainText("1,781 images");
  await expect(sources).toContainText("129");
  // The newest quarter ended after the study period.
  await expect(main.getByRole("table").getByRole("row").nth(1)).toContainText(
    "outside the study period",
  );
});

test("result: share moves, hindsight and quarters with few stores", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  const main = mainOf(page);
  await openDetails(page);
  const settings = main.getByRole("button", { name: "How it is calculated" });

  // Any other share move shows values and says nothing about a link.
  await settings.click();
  const move = page.getByRole("combobox", { name: "Share move" });
  await choose(page, move, "After the report");
  await expect(answer(page)).toContainText(
    "Values only: a link is tested only around the report.",
  );
  await expect(answer(page)).not.toContainText("(39 quarters)");
  await choose(page, move, "Around the report");
  await expect(answer(page)).toContainText("(39 quarters)");

  // Without hindsight, images published after the report do not count.
  await expect(page.getByTestId("hindsight-badge")).toBeVisible();
  await page.getByRole("radio", { name: "Known before the report" }).click();
  await expect(page.getByTestId("hindsight-badge")).toBeHidden();
  await expect(answer(page)).toContainText("only 0 of the 12 quarters needed");
  await page.getByRole("radio", { name: "All images" }).click();
  await page.keyboard.press("Escape");

  // A chain with few stores has marked values, but no answer. They can be
  // hidden: then only the number of stores is given.
  await choose(page, main.getByRole("combobox", { name: "Chain" }), /EX11/);
  await expect(answer(page)).toContainText("0 of 12 quarters");
  const newest = main.getByRole("table").getByRole("row").nth(1);
  await expect(newest).toContainText("14 of 30 stores needed");
  await expect(newest).toContainText("+1.8 pp");
  await settings.click();
  await page
    .getByRole("switch", { name: "Show quarters with few stores" })
    .click();
  await page.keyboard.press("Escape");
  await expect(newest).toContainText("Not enough data");
  await expect(newest).not.toContainText("+1.8 pp");
  await expect(answer(page)).toContainText("0 of 12 quarters");
});

test("result: all chains lead to a chain and to a quarter's images", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  const main = mainOf(page);
  await showAllChains(page);
  // Three of the twelve chains have no prices or too few stores. r is 0.280,
  // the interval from leaving out one chain at a time.
  await expect(answer(page)).toContainText("(326 quarters of 9 chains)");
  await openDetails(page);
  await expect(main).toContainText("+0.28");
  await expect(main).toContainText("+0.11 to +0.43");
  await expect(main.getByRole("table").getByRole("row")).toHaveCount(13);
  // 17,644 images; left out are 435 on shared lots, 180 by the review, 167
  // too coarse and 150 with gaps.
  const sources = main.getByRole("region", { name: "Sources and limits" });
  await expect(sources).toContainText("16,712 images");
  await expect(sources).toContainText("932");

  // The value of a quarter can be followed down to a single image.
  await main
    .getByRole("row", { name: /EX1 Northfield/ })
    .getByRole("button", { name: "Oct 31, 2026" })
    .click();
  const quarter = page.getByRole("dialog", {
    name: "Northfield Market, quarter to Oct 31, 2026",
  });
  await expect(quarter).toContainText("+1.0 pp");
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
  await expect(page.getByTestId("question")).toContainText("Millrace Tools");
});

test("result: a share that is no longer traded is said to be one", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  const main = mainOf(page);
  await expect(page.getByTestId("delisted")).toHaveCount(0);
  await expectAtMostOneMainButton(page);
  await choose(page, main.getByRole("combobox", { name: "Chain" }), /EX4\b/);
  await expect(page.getByTestId("delisted")).toContainText(
    "has not been traded since 2021",
  );
  await expectAtMostOneMainButton(page);
});

test("stores: filter the list, open one and step through its images", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  await openPage(page, "Stores");
  // The example has no map: its places are invented. A store shows at once.
  await expect(page.getByTestId("store-view")).toBeVisible();
  const list = page.getByRole("complementary");
  const entries = list.getByRole("button", { name: /%$/ });
  const chain = list.getByRole("combobox", { name: "Chain" });

  await choose(page, chain, "Copper Basket");
  await expect(entries).toHaveCount(44);
  await list.getByRole("searchbox").fill("copper basket 44");
  await expect(entries).toHaveCount(1);
  await list.getByRole("searchbox").fill("no such store");
  await expect(entries).toHaveCount(0);
  await list.getByRole("searchbox").fill("");
  await choose(page, chain, "All chains");

  // One click shows the store with the newest of its images.
  await list.getByRole("button", { name: /^Northfield Market 1 / }).click();
  const store = page.getByTestId("store-view");
  await expect(store).toContainText("43% full");
  await expect(store).toContainText("124 cars on about 291 spaces");
  const images = store.getByRole("radiogroup").getByRole("radio");
  await expect(images).toHaveCount(41);
  await expect(images.last()).toBeChecked();
  // The arrow keys go from image to image at once, held as long as a
  // finger does; one left out says why.
  await page.keyboard.press("ArrowLeft", { delay: 50 });
  await expect(store.getByRole("radio", { name: /May 7, 2026/ })).toBeChecked();
  await page.keyboard.press("ArrowLeft", { delay: 50 });
  await expect(
    store.getByRole("radio", { name: /Mar 10, 2026/ }),
  ).toBeChecked();
  await expect(store).toContainText("107 cars on about 291 spaces");
  await expect(store).toContainText(
    "Not part of the result: Image has gaps over the lot",
  );

  await store.getByRole("button", { name: "Details" }).click();
  const details = page.getByRole("dialog", { name: /Northfield Market 1/ });
  await expect(details).toContainText("about 291 spaces");
  // 41 images and the header.
  await expect(details.getByRole("table").getByRole("row")).toHaveCount(42);
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await store.getByRole("button", { name: "Back to all stores" }).click();
  await expect(store).toBeHidden();
});

test("stores: the table sorts, filters and opens a store", async ({
  launch,
}) => {
  const { page } = await launch();
  await openExample(page);
  await openPage(page, "Stores");
  const main = mainOf(page);
  await main.getByRole("button", { name: "Back to all stores" }).click();
  const stores = main.getByRole("table");
  // The list beside an opened store shows it, hundreds of rows down.
  await stores
    .getByRole("button", { name: "Brightwater Outfitters 1", exact: true })
    .click();
  await expect(
    page
      .getByRole("complementary")
      .getByRole("button", { name: /^Brightwater Outfitters 1\b/ }),
  ).toBeInViewport();
  await main.getByRole("button", { name: "Back to all stores" }).click();
  await choose(
    page,
    main.getByRole("combobox", { name: "Chain" }),
    "Northfield Market",
  );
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
  await expect(page.getByTestId("store-view")).toContainText("43% full");
});
