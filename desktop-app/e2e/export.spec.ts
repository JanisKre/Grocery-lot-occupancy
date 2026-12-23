import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import {
  answerSaveDialog,
  choose,
  mainOf,
  openDetails,
  openExample,
  openPage,
} from "./app";
import { CHAIN, COUNTED_HELD_OUT, QUARTERS, STORES } from "./measured";
import { expect, launchMeasured, test } from "./test";

async function openExport(page: Page, rows: string): Promise<Locator> {
  await openDetails(page);
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export figures" });
  await choose(
    page,
    dialog.getByRole("combobox", { name: "One row per" }),
    rows,
  );
  await choose(page, dialog.getByRole("combobox", { name: "Format" }), "CSV");
  return dialog;
}

const PILOT_NOTICE = "Esri Wayback: pilot only, not for publication";

/** The lines of a CSV file the app wrote, without the header. */
function readRows(path: string): string[] {
  const text = readFileSync(path, "utf8");
  // Excel reads UTF-8 only with this mark.
  expect(text.startsWith("\uFEFF")).toBe(true);
  return text.trimEnd().split("\r\n").slice(1);
}

test("counts from pilot images stay in the app unless asked for", async ({
  launch,
  folder,
}) => {
  const { app, page } = await launchMeasured(launch, folder, {
    prices: true,
  });
  // By default nothing is written: every image comes from Esri.
  const images = join(folder, "images.csv");
  await answerSaveDialog(app, images);
  let dialog = await openExport(page, "Image");
  await dialog.getByRole("button", { name: "Save file" }).click();
  await expect(dialog).toContainText("Nothing to export");
  expect(existsSync(images)).toBe(false);

  await dialog.getByRole("checkbox", { name: "Include pilot images" }).click();
  await dialog.getByRole("button", { name: "Save file" }).click();
  await expect.poll(() => existsSync(images)).toBe(true);
  await expect(dialog).toBeHidden();
  const rows = readRows(images);
  expect(rows).toHaveLength(STORES * QUARTERS.length);
  expect(rows.filter((row) => !row.includes(PILOT_NOTICE))).toEqual([]);

  // The table per quarter: the held-out ones carry no return, and no
  // close is anywhere in the file.
  const quarters = join(folder, "quarters.csv");
  await answerSaveDialog(app, quarters);
  dialog = await openExport(page, "Chain and quarter");
  await dialog.getByRole("checkbox", { name: "Include pilot images" }).click();
  await dialog.getByRole("button", { name: "Save file" }).click();
  await expect(dialog).toBeHidden();
  const byQuarter = readRows(quarters);
  expect(byQuarter).toHaveLength(QUARTERS.length);
  expect(byQuarter.every((row) => row.startsWith(`KR,${CHAIN},`))).toBe(true);
  expect(byQuarter.every((row) => row.includes(PILOT_NOTICE))).toBe(true);
  const heldOut = byQuarter.filter((row) => row.split(",")[5] === "true");
  expect(heldOut).toHaveLength(COUNTED_HELD_OUT);
  expect(heldOut.every((row) => row.includes(",held-out,"))).toBe(true);
});

test("exported example figures say that they are invented", async ({
  launch,
  folder,
}) => {
  const { app, page } = await launch();
  await openExample(page);
  await openPage(page, "Result");

  // Cancelling the system's dialog writes nothing and reports no error.
  await answerSaveDialog(app, null);
  let dialog = await openExport(page, "Store");
  await dialog.getByRole("button", { name: "Save file" }).click();
  await expect(dialog.getByRole("button", { name: "Save file" })).toBeEnabled();
  await page.keyboard.press("Escape");

  const path = join(folder, "stores.csv");
  await answerSaveDialog(app, path);
  dialog = await openExport(page, "Store");
  await dialog.getByRole("button", { name: "Save file" }).click();
  await expect(page.getByText("451 rows saved")).toBeVisible();
  const rows = readRows(path);
  expect(rows).toHaveLength(451);
  expect(rows.filter((row) => !row.includes("invented"))).toEqual([]);
});

test("the table holds the measure of fill the page shows", async ({
  launch,
  folder,
}) => {
  const { app, page } = await launch();
  await openExample(page);
  await openDetails(page);
  const main = mainOf(page);
  await main.getByRole("button", { name: "How it is calculated" }).click();
  await page.getByRole("radio", { name: "Adjusted for the day" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("verdict")).toContainText(
    "Fill is adjusted for weekday and holidays here.",
  );
  await expect(page.getByTestId("changed-settings")).toBeVisible();

  const path = join(folder, "adjusted.csv");
  await answerSaveDialog(app, path);
  const dialog = await openExport(page, "Chain and quarter");
  await expect(dialog.getByTestId("export-measure")).toContainText(
    "adjusted for weekday and holidays",
  );
  await dialog.getByRole("button", { name: "Save file" }).click();
  await expect(dialog).toBeHidden();
  const rows = readRows(path);
  expect(rows.length).toBeGreaterThan(50);
  expect(
    rows.filter((row) => !row.includes("adjusted for weekday and holidays")),
  ).toEqual([]);
});

test("a saved picture shows the chart alone, without dialog and buttons", async ({
  launch,
  folder,
}) => {
  const { app, page } = await launchMeasured(launch, folder, { prices: true });
  await page.emulateMedia({ colorScheme: "light" });
  const chart = mainOf(page).getByRole("figure").first();
  const button = chart.getByRole("button", { name: "Save as picture" });
  const card = (await chart.boundingBox())!;
  const icon = (await button.boundingBox())!;

  const path = join(folder, "chart.png");
  await answerSaveDialog(app, path);
  await button.click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("Save a picture with pilot images?");
  expect(existsSync(path)).toBe(false);
  await dialog.getByRole("button", { name: "Save anyway" }).click();
  await expect(page.getByText("Picture saved: chart.png")).toBeVisible();

  const { width } = await sharp(path).metadata();
  const scale = width / card.width;
  /** The darkest value in a part of the card, given in the page's pixels. */
  const darkest = async (
    left: number,
    top: number,
    w: number,
    h: number,
  ): Promise<number> => {
    const [x, y, partWidth, partHeight] = [left, top, w, h].map((value) =>
      Math.round(value * scale),
    );
    const { channels } = await sharp(path)
      .extract({ left: x, top: y, width: partWidth, height: partHeight })
      .toBuffer()
      .then((part) => sharp(part).stats());
    return Math.min(...channels.slice(0, 3).map(({ min }) => min));
  };
  // A dialog would shade the card's empty margin.
  expect(await darkest(4, 20, 8, card.height - 40)).toBeGreaterThan(250);
  // Where the button was, nothing is left.
  expect(
    await darkest(icon.x - card.x, icon.y - card.y, icon.width, icon.height),
  ).toBeGreaterThan(250);
  // The chart itself is there.
  expect(await darkest(20, 20, card.width - 40, card.height - 40)).toBeLessThan(
    100,
  );
});
