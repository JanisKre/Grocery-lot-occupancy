import {
  expectAtMostOneMainButton,
  mainOf,
  openPage,
  openWatchlistFile,
} from "./app";
import { TICKER, writeWatchlistFile } from "./measured";
import { answerRequests, ARCHIVE, installDetector } from "./offline";
import { expect, test } from "./test";

/** Real stores nobody has looked at yet; the outside world is answered here. */

const newest = ARCHIVE.at(-1)!;

test("a store without an outline shows its dated images after one click", async ({
  launch,
  folder,
}) => {
  const launched = await launch();
  const { app, page } = launched;
  await answerRequests(app);
  await openWatchlistFile(
    launched,
    writeWatchlistFile(folder, { count: 2, outlines: false }),
  );
  await openPage(page, "Stores");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Invented store 1/ })
    .click();

  const store = mainOf(page).getByTestId("store-view");
  const images = store.getByRole("radiogroup").getByRole("radio");
  await expect(images).toHaveCount(ARCHIVE.length);
  await expect(images.first()).toHaveAccessibleName(/Jun 11, 2018/);
  await expect(images.last()).toHaveAccessibleName(/Jun 14, 2021/);
  await expect(images.last()).toHaveAccessibleName(/Satellite, 0\.3 m/);
  await expect(images.last()).toBeChecked();
  const shown = store.locator(".leaflet-tile-loaded");
  await expect(shown.first()).toHaveAttribute(
    "src",
    new RegExp(`/tile/${newest.release}/`),
  );
  // Another date shows the image of that day.
  await images.first().click();
  await expect(store).toContainText("Jun 11, 2018 Satellite image");
  await expect(
    store.locator(`.leaflet-tile-loaded[src*="/tile/${ARCHIVE[0].release}/"]`),
  ).not.toHaveCount(0);
  // Nothing is counted, and one button changes that.
  await expect(images.last()).toHaveAccessibleName(/not counted/);
  await expect(
    store.getByRole("button", { name: "Analyse this store" }),
  ).toBeEnabled();
});

test("without OpenStreetMap the cars are counted in an assumed area", async ({
  launch,
  folder,
}) => {
  installDetector(folder);
  const launched = await launch({ userData: folder });
  const { app, page } = launched;
  await answerRequests(app);
  await openWatchlistFile(
    launched,
    writeWatchlistFile(folder, { count: 2, outlines: false }),
  );
  await openPage(page, "Stores");
  await mainOf(page)
    .getByRole("button", { name: "Start analysis", exact: true })
    .click();
  await expect(mainOf(page).getByRole("status")).toHaveText(
    "2 of 2 stores analysed",
  );
  const [job] = await page.evaluate(() => window.api.listJobs());
  expect(job).toMatchObject({ kind: "analyse", state: "done", failed: 0 });

  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Invented store 1/ })
    .click();
  const store = mainOf(page).getByTestId("store-view");
  await expect(store.getByTestId("store-hint")).toContainText("assumed area");
  await expect(store).toContainText(/[1-9]\d* cars/);
  await expect(store).toContainText(
    "Not part of the result: The area is only assumed",
  );
  // An assumed area says nothing about how full the lot is, and it cannot
  // be waved through: the lot has to be drawn.
  await expect(store).not.toContainText("% full");
  await expect(
    store.getByRole("button", { name: "Draw the lot" }),
  ).toHaveAttribute("data-variant", "default");
  await expect(store.getByRole("button", { name: /confirm/i })).toHaveCount(0);

  // The result says so too: counted, but nothing to compare.
  await openPage(page, "Link");
  const steps = mainOf(page)
    .getByRole("list", { name: "How the answer comes about" })
    .getByRole("listitem");
  await expect(steps.nth(0)).toContainText(String(2 * ARCHIVE.length));
  await expect(steps.nth(2)).toContainText("0 of 30 stores");
  await expectAtMostOneMainButton(page);
  await expect(page.getByRole("region", { name: "Answer" })).toContainText(
    "No answer yet",
  );
  const quarters = await page.evaluate(async (ticker) => {
    const [{ id }] = await window.api.listWatchlists();
    const chain = await window.api.analysisChain({
      watchlistId: id,
      ticker,
      window: "announcement",
      knowledge: "hindsight",
      includeHeldOut: false,
    });
    return chain?.quarters.filter(({ level }) => level.value != null) ?? [];
  }, TICKER);
  expect(quarters).toEqual([]);
});

test("without any map the stores are counted, and the map can be asked again", async ({
  launch,
  folder,
}) => {
  installDetector(folder);
  const launched = await launch({ userData: folder });
  const { app, page } = launched;
  await answerRequests(app, "silent");
  await openWatchlistFile(
    launched,
    writeWatchlistFile(folder, { count: 2, outlines: false }),
  );
  await expectAtMostOneMainButton(page);
  await openPage(page, "Stores");
  const main = mainOf(page);
  await main
    .getByRole("button", { name: "Start analysis", exact: true })
    .click();
  await expect
    .poll(async () => (await page.evaluate(() => window.api.listJobs()))[0])
    .toMatchObject({ state: "done", done: 2, failed: 0, awaitingMap: 2 });

  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Invented store 1/ })
    .click();
  const store = main.getByTestId("store-view");
  const hint = store.getByTestId("store-hint");
  await expect(hint).toContainText("The map did not answer");
  await expect(store).toContainText(/[1-9]\d* cars/);
  await expect(store).not.toContainText("% full");
  const ask = hint.getByRole("button", { name: "Ask the map again" });
  await expect(ask).toHaveAttribute("data-variant", "default");
  await expect(
    hint.getByRole("button", { name: "Draw the lot" }),
  ).toHaveAttribute("data-variant", "outline");

  // The map answers again, without a restart of the app.
  await answerRequests(app, "lot");
  await ask.click();
  await expect(store).toContainText(
    /[1-9]\d* cars on about \d+ spaces: \d+% full/,
  );
  await expect(store).not.toContainText("Not part of the result");
  await expect(hint).toHaveCount(0);
  // The detector sees the same cars in every image, which passes for one
  // picture published four times: only the newest is used.
  const states = (): Promise<string[]> =>
    page.evaluate(async () => {
      const [{ id }] = await window.api.listWatchlists();
      const rows = await window.api.storeOccupancy({ watchlistId: id });
      return rows
        .map((r) =>
          r.awaitsMap ? "awaits the map" : `${r.usable} of ${r.counted} used`,
        )
        .sort();
    });
  expect(await states()).toEqual(["1 of 4 used", "awaits the map"]);

  // The Link page asks for every store that still waits.
  await openPage(page, "Link");
  await expectAtMostOneMainButton(page);
  await main.getByRole("button", { name: "Ask the map again" }).click();
  await expect.poll(states).toEqual(["1 of 4 used", "1 of 4 used"]);
  await expectAtMostOneMainButton(page);
});

test("an analysis that stops as a whole says why and can be tried again", async ({
  launch,
  folder,
}) => {
  // Without a detector in the profile, and its download fails.
  const launched = await launch();
  const { app, page } = launched;
  await answerRequests(app);
  await openWatchlistFile(
    launched,
    writeWatchlistFile(folder, { count: 2, outlines: false }),
  );
  await openPage(page, "Stores");
  await mainOf(page)
    .getByRole("button", { name: "Start analysis", exact: true })
    .click();
  const bar = page.getByTestId("failed-bar");
  await expect(bar).toContainText("car detection");
  await expect(bar.getByRole("button", { name: "Try again" })).toBeEnabled();
});

test("the corners of a lot can be moved with the keyboard", async ({
  launch,
  folder,
}) => {
  const launched = await launch();
  const { app, page } = launched;
  await answerRequests(app);
  await openWatchlistFile(launched, writeWatchlistFile(folder, { count: 1 }));
  await openPage(page, "Stores");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Invented store 1/ })
    .click();
  await page
    .getByTestId("store-view")
    .getByRole("button", { name: "Details" })
    .click();
  const details = page.getByRole("dialog", { name: /Invented store 1/ });
  await details.getByRole("tab", { name: "Outline" }).click();
  await expect(details).toContainText("6,000 m²");
  await details.getByRole("button", { name: "Edit outline" }).click();
  await expect(
    details.getByRole("button", { name: /^Corner \d$/ }),
  ).toHaveCount(4);
  // The first corner is the south-western one: down and left is larger.
  await details.getByRole("button", { name: "Corner 1" }).focus();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(details.getByRole("button", { name: "Corner 1" })).toBeFocused();
  await details.getByRole("button", { name: "Save outline" }).click();
  const area = async (): Promise<number> =>
    page.evaluate(async () => {
      const [{ id }] = await window.api.listWatchlists();
      const list = await window.api.loadWatchlist({ watchlistId: id });
      return list?.stores[0].lot?.areaSqm ?? 0;
    });
  await expect.poll(area).toBeGreaterThan(6_100);
});
