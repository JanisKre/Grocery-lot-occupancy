import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expectAtMostOneMainButton, mainOf, openPage } from "./app";
import {
  CHAIN,
  QUARTERS_USED,
  STORES,
  writePriceFile,
  writeWatchlistFile,
} from "./measured";
import { writeXlsx } from "../src/main/services/io/xlsx-write";
import { expect, importPrices, launchMeasured, test } from "./test";

test("a store file: bad rows are named, the others are added", async ({
  launch,
  folder,
}) => {
  const { page } = await launch();
  await mainOf(page)
    .getByRole("button", { name: "Choose real stores" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add stores" });
  await dialog.getByRole("tab", { name: "From a file" }).click();

  const damaged = join(folder, "damaged.xlsx");
  writeFileSync(damaged, "not a workbook");
  const input = dialog.locator("input[type=file]");
  await input.setInputFiles(damaged);
  await expect(page.getByText("The file could not be read")).toBeVisible();

  const path = join(folder, "stores.csv");
  writeFileSync(
    path,
    [
      "Name;Chain;Ticker;Latitude;Longitude;State",
      "Invented store A;Kroger;KR;39.1;-94.5;MO",
      '"Invented; store B";Kroger;KR;39.2;-94.6;MO',
      "Outside the US;Kroger;KR;48.1;11.5;",
      "Nowhere;Kroger;KR;;;MO",
      "Invented store A;Kroger;KR;39.1;-94.5;MO",
    ].join("\n"),
  );
  await input.setInputFiles(path);
  await expect(dialog).toContainText("2 of 5 rows can be used");
  await expect(dialog).toContainText("(row 4)");
  await expect(dialog).toContainText("(row 5)");
  await expect(dialog).toContainText("1 row repeats another and is skipped");
  // An impatient double click adds the stores once.
  await dialog.getByRole("button", { name: "Add and count cars" }).dblclick();
  await expect(dialog).toBeHidden();
  await openPage(page, "Stores");
  const list = page.getByRole("complementary");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list).toContainText("Invented; store B");
  expect(
    (await page.evaluate(() => window.api.listWatchlists())).map(
      ({ stores }) => stores,
    ),
  ).toEqual([2]);
});

test("a store file: an Excel workbook is read like a text file", async ({
  launch,
  folder,
}) => {
  const { page } = await launch();
  await mainOf(page)
    .getByRole("button", { name: "Choose real stores" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add stores" });
  await dialog.getByRole("tab", { name: "From a file" }).click();
  const input = dialog.locator("input[type=file]");
  // A workbook goes through the app's own reader, in its own process: a
  // note above the column names, numbers as numbers, a notes sheet first.
  const workbook = join(folder, "stores.xlsx");
  writeFileSync(
    workbook,
    writeXlsx([
      { name: "Notes", rows: [["Invented stores for a test"]] },
      {
        name: "Stores",
        rows: [
          ["Invented stores"],
          [],
          ["Name", "Chain", "Ticker", "Latitude", "Longitude", "State"],
          ["Invented store X", "Kroger", "KR", 39.3, -94.7, "MO"],
          ["Nowhere", "Kroger", "KR", null, null, "MO"],
          ["Invented store Y", "Kroger", "KR", 39.4, -94.8, "MO"],
        ],
      },
    ]),
  );
  await input.setInputFiles(workbook);
  await expect(dialog).toContainText("2 of 3 rows can be used");
  await expect(dialog).toContainText("(row 5)");
});

test("a store file: a problem is described in words", async ({
  launch,
  folder,
}) => {
  const { page } = await launch();
  await mainOf(page)
    .getByRole("button", { name: "Choose real stores" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add stores" });
  await dialog.getByRole("tab", { name: "From a file" }).click();
  const path = join(folder, "stores.csv");
  writeFileSync(path, "Name,Chain,Lat,Lon\nInvented store,Kroger,,\n");
  await dialog.locator("input[type=file]").setInputFiles(path);
  await expect(dialog).toContainText("1 row without a location");
});

test("a price file: wrong files are refused, a good one gives a result", async ({
  launch,
  folder,
}) => {
  const { page } = await launchMeasured(launch, folder, { prices: false });
  const main = mainOf(page);
  const missing = "No answer yet: the share prices of Kroger are missing.";
  await expect(page.getByRole("region", { name: "Answer" })).toContainText(
    missing,
  );
  await expectAtMostOneMainButton(page);

  await main.getByRole("button", { name: "Load prices" }).click();
  const dialog = page.getByRole("dialog", { name: "Load share prices" });
  // Without a key the way to one comes first, the file is folded away.
  await expect(
    dialog.getByRole("link", { name: "Get a key from Twelve Data" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Use a file instead" }).click();
  const submit = dialog.getByRole("button", { name: "Import prices" });
  const wrong: [name: string, content: string, problem: RegExp][] = [
    ["days.csv", "Date,Close\n03/04/2024,10\n05/06/2024,11\n", /two ways/],
    ["twice.csv", "Date,Close\n2024-01-02,10\n2024-01-02,9\n", /occur twice/],
    ["zero.csv", "Date,Close\n2024-01-02,10\n2024-01-03,0\n", /zero or below/],
    ["other.csv", "foo,bar\n1,2\n", /No column with closes/],
  ];
  for (const [name, content, problem] of wrong) {
    const path = join(folder, name);
    writeFileSync(path, content);
    await dialog.locator("input[type=file]").setInputFiles(path);
    await expect(dialog).toContainText(name);
    await expect(dialog).toContainText(problem);
    await expect(submit).toBeDisabled();
    await dialog.getByRole("button", { name: "Other file" }).click();
  }
  await dialog
    .locator("input[type=file]")
    .setInputFiles(writePriceFile(folder, "invented closes.csv"));
  await expect(dialog).toContainText("Jan 2, 2018 to Dec 31, 2025");
  await submit.click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole("region", { name: "Answer" })).toContainText(
    `(${QUARTERS_USED} quarters)`,
  );
  await expect(main).not.toContainText(missing);
  await expectAtMostOneMainButton(page);
  await openPage(page, "Settings");
  await page.getByRole("tab", { name: "Prices" }).click();
  const stored = page.getByRole("row", { name: new RegExp(CHAIN) });
  await expect(stored).toContainText("invented closes.csv");
  await expect(stored).toContainText("Adjusted");
});

test("a jump in the closes stays out of the result until confirmed", async ({
  launch,
  folder,
}) => {
  const { page } = await launchMeasured(launch, folder, { prices: false });
  const result = page.getByRole("region", { name: "Answer" });
  // Reported on June 15, 2023 before the close: the jump falls into the
  // three days around the report on the quarter to May 20.
  await importPrices(page, writePriceFile(folder, "split.csv", "2023-06-15"));
  const jumps = page.getByRole("dialog", { name: "Large moves of KR" });
  const day = jumps.getByRole("checkbox", { name: "Real move Jun 15, 2023" });
  await expect(jumps.getByRole("checkbox")).toHaveCount(1);
  await expect(day).not.toBeChecked();
  await jumps.getByRole("button", { name: "Done" }).click();
  await expect(result).toContainText(`(${QUARTERS_USED - 1} quarters)`);

  await openPage(page, "Settings");
  await page.getByRole("tab", { name: "Prices" }).click();
  await page.getByRole("button", { name: "Check 1 large move" }).click();
  await day.click();
  await expect(day).toBeChecked();
  await jumps.getByRole("button", { name: "Done" }).click();
  await openPage(page, "Result");
  await expect(result).toContainText(`(${QUARTERS_USED} quarters)`);
});

test("a watchlist file opened from the file manager is added", async ({
  launch,
  folder,
}) => {
  const { app, page } = await launch();
  const path = writeWatchlistFile(folder);
  const watchlists = (): Promise<string[]> =>
    page.evaluate(async () =>
      (await window.api.listWatchlists()).map(
        ({ name, stores }) => `${name}: ${stores}`,
      ),
    );
  const added = `Invented stores: ${STORES}`;
  // macOS names the file in an event ...
  await app.evaluate(({ app }, file) => {
    app.emit("open-file", { preventDefault: () => undefined }, file);
  }, path);
  await expect.poll(watchlists).toEqual([added]);
  await openPage(page, "Stores");
  await expect(mainOf(page).getByRole("status")).toContainText(
    `of ${STORES} stores`,
  );
  // ... the others on the command line of a second start, here relative to
  // the folder it was started in.
  await app.evaluate(
    ({ app }, [name, workingDirectory]) => {
      app.emit(
        "second-instance",
        {},
        ["app", "--flag", name],
        workingDirectory,
      );
    },
    [basename(path), folder],
  );
  await expect.poll(async () => (await watchlists()).length).toBe(2);
});

test("a chain is removed with its stores, its prices on request", async ({
  launch,
  folder,
}) => {
  const { page } = await launchMeasured(launch, folder, { prices: true });
  await page.getByRole("button", { name: "Manage chains" }).click();
  const dialog = page.getByRole("dialog", { name: "Manage chains" });
  await expect(dialog.getByRole("row", { name: /KR/ })).toContainText(
    `${STORES}`,
  );
  await dialog.getByRole("button", { name: `Remove ${CHAIN}` }).click();
  const confirm = page.getByRole("dialog", { name: `Remove ${CHAIN}?` });
  await expect(confirm).toContainText(`${STORES} stores`);
  await confirm.getByRole("checkbox").click();
  await confirm.getByRole("button", { name: "Remove chain" }).click();
  await expect(confirm).toBeHidden();
  await expect(dialog).toContainText("No chain in this list yet");
  await dialog.getByRole("button", { name: "Done" }).click();
  expect(
    await page.evaluate(async () => ({
      stores: (await window.api.listWatchlists()).map((w) => w.stores),
      series: (await window.api.priceStatus()).series.length,
    })),
  ).toEqual({ stores: [0], series: 0 });
});
