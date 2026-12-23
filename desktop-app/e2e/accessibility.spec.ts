import type { Page } from "@playwright/test";
import {
  mainOf,
  openDetails,
  openExample,
  openPage,
  openWatchlistFile,
  showAllChains,
} from "./app";
import { seriousViolations } from "./axe";
import { CHAIN, writeWatchlistFile } from "./measured";
import { answerRequests, ARCHIVE, installDetector } from "./offline";
import { expect, test } from "./test";

/** Without animations, so that no check meets a half-faded dialog. */
async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(
    (value) => localStorage.setItem("glo-theme", value),
    theme,
  );
  await page.reload();
  await expect(page.locator("html")).toHaveClass(
    theme === "dark" ? /dark/ : /^(?!.*dark)/,
  );
}

for (const theme of ["light", "dark"] as const) {
  test(`no serious WCAG violation on any page, ${theme}`, async ({
    launch,
  }) => {
    test.slow();
    const { page } = await launch();
    await setTheme(page, theme);
    const found: string[] = [];
    const check = async (what: string): Promise<void> => {
      found.push(...(await seriousViolations(page, `${theme}, ${what}`)));
    };

    await check("start");
    await mainOf(page)
      .getByRole("button", { name: "Choose real stores" })
      .click();
    await expect(
      page.getByRole("dialog").getByRole("checkbox"),
    ).not.toHaveCount(0);
    await check("add stores");
    await page.keyboard.press("Escape");

    await openExample(page);
    const main = mainOf(page);
    await expect(page.getByTestId("verdict")).toBeVisible();
    await check("one chain");
    await openDetails(page);
    for (const fold of [/^From the lot to the share/, /^Cross-checks/])
      await main.getByRole("button", { name: fold }).click();
    await expect(page.getByTestId("link-return")).toBeVisible();
    await expect(page.getByTestId("cross-checks")).toBeVisible();
    await check("details");
    await main.getByRole("button", { name: "How it is calculated" }).click();
    await expect(
      page.getByRole("combobox", { name: "Share move" }),
    ).toBeVisible();
    await check("how it is calculated");
    await page.keyboard.press("Escape");
    await main.getByRole("table").getByRole("button").first().click();
    await expect(page.getByRole("dialog").getByRole("table")).not.toHaveCount(
      0,
    );
    await check("quarter");
    await page.keyboard.press("Escape");
    await showAllChains(page);
    await openDetails(page);
    await expect(main.getByRole("table")).toBeVisible();
    await check("all chains");
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("export");
    await page.keyboard.press("Escape");

    await openPage(page, "Stores");
    await expect(page.getByTestId("store-view")).toBeVisible();
    await check("first store");
    await main.getByRole("button", { name: "Back to all stores" }).click();
    await main.getByRole("radio", { name: "Table" }).click();
    await expect(main.getByRole("table")).toBeVisible();
    await check("table");
    await main
      .getByRole("table")
      .getByRole("button", { name: "Brightwater Outfitters 1", exact: true })
      .click();
    await expect(page.getByTestId("store-view")).toBeVisible();
    await check("store");
    await main.getByRole("button", { name: "Details" }).click();
    await expect(page.getByRole("dialog").getByRole("table")).toBeVisible();
    await check("store details");
    for (const tab of ["Outline", "Details and sources"]) {
      await page.getByRole("dialog").getByRole("tab", { name: tab }).click();
      await check(`store details, ${tab}`);
    }
    await page.keyboard.press("Escape");

    await openPage(page, "Settings");
    const sections = page.getByRole("tab");
    await expect(sections).toHaveCount(5);
    for (const section of await sections.all()) {
      await section.click();
      await check(`settings, ${await section.innerText()}`);
    }
    expect(found, found.join("\n")).toEqual([]);
  });

  test(`no serious WCAG violation while real stores are analysed, ${theme}`, async ({
    launch,
    folder,
  }) => {
    installDetector(folder);
    const launched = await launch({ userData: folder });
    const { app, page } = launched;
    await setTheme(page, theme);
    await answerRequests(app);
    await openWatchlistFile(
      launched,
      writeWatchlistFile(folder, { count: 2, outlines: false }),
    );
    const found: string[] = [];
    const check = async (what: string): Promise<void> => {
      found.push(...(await seriousViolations(page, `${theme}, ${what}`)));
    };
    const main = mainOf(page);
    await expect(page.getByTestId("question")).toContainText(CHAIN);
    await check("nothing analysed");
    await openPage(page, "Stores");
    await expect(page.locator(".leaflet-container")).toBeVisible();
    await check("map");
    await page
      .getByRole("complementary")
      .getByRole("button", { name: /^Invented store 1/ })
      .click();
    const store = page.getByTestId("store-view");
    await expect(store.getByRole("radio")).toHaveCount(ARCHIVE.length);
    await check("dated images");
    await store.getByRole("button", { name: "Count cars here" }).click();
    await expect(page.getByTestId("store-hint")).toContainText("assumed area");
    await check("assumed area");
    await store.getByRole("button", { name: "Draw the lot" }).click();
    const details = page.getByRole("dialog", { name: /Invented store 1/ });
    await expect(details.getByRole("button", { name: "Cancel" })).toBeVisible();
    await check("drawing the lot");
    // Escape first ends the drawing, then closes the dialog.
    await details.getByRole("button", { name: "Cancel" }).click();
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await openPage(page, "Result");
    await expect(
      main.getByRole("list", { name: "What is still missing" }),
    ).toContainText("0 of 30 stores");
    await check("nothing to compare");
    expect(found, found.join("\n")).toEqual([]);
  });
}

test("the way to a result works with the keyboard alone", async ({
  launch,
}) => {
  const { page } = await launch();
  const press = (key: string): Promise<void> => page.keyboard.press(key);
  /** Tabs on until the element has the focus. */
  const tabTo = async (name: RegExp): Promise<void> => {
    for (let i = 0; i < 60; i++) {
      await press("Tab");
      const label = await page.evaluate(() => {
        const el = document.activeElement;
        return el?.getAttribute("aria-label") ?? el?.textContent ?? "";
      });
      if (name.test(label)) return;
    }
    throw new Error(`Tab never reaches ${name}`);
  };
  await tabTo(/^See the example$/);
  await press("Enter");
  await expect(page.getByTestId("example-bar")).toBeVisible();
  await expect(page.getByTestId("verdict")).toBeVisible();

  // The chart is a slider: arrows move through the quarters, Enter opens one.
  await tabTo(/^Fill and share price by fiscal quarter$/);
  const chart = page.getByRole("slider", {
    name: "Fill and share price by fiscal quarter",
  });
  await expect(chart).toBeFocused();
  await press("End");
  await expect(chart).toHaveAttribute("aria-valuetext", /Oct 31, 2026/);
  await press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuetext", /Jul 31, 2026/);
  await press("Enter");
  const quarter = page.getByRole("dialog", { name: /quarter to Jul 31, 2026/ });
  await expect(quarter).toBeVisible();
  await press("Escape");
  await expect(quarter).toBeHidden();
  await expect(chart).toBeFocused();
});
