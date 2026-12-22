import type { Page } from "@playwright/test";
import { mainOf, openExample, openPage } from "./app";
import { seriousViolations } from "./axe";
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
    await mainOf(page).getByRole("button", { name: "Add stores" }).click();
    await expect(
      page.getByRole("dialog").getByRole("checkbox"),
    ).not.toHaveCount(0);
    await check("add stores");
    await page.keyboard.press("Escape");

    await openExample(page);
    await expect(page.getByRole("status")).toContainText(["451 stores"]);
    await check("map");
    await openPage(page, "Occupancy");
    await expect(mainOf(page).getByRole("slider").first()).toBeVisible();
    await check("occupancy");
    await mainOf(page)
      .getByRole("button", { name: "Northfield Market 1", exact: true })
      .or(mainOf(page).getByRole("table").getByRole("button").nth(9))
      .first()
      .click();
    await expect(page.getByRole("dialog").getByRole("table")).toBeVisible();
    await check("store");
    for (const tab of ["Outline", "Details and sources"]) {
      await page.getByRole("dialog").getByRole("tab", { name: tab }).click();
      await check(`store, ${tab}`);
    }
    await page.keyboard.press("Escape");

    await openPage(page, "Lots vs. price");
    await expect(page.getByTestId("verdict")).toBeVisible();
    await check("one chain");
    await mainOf(page).getByRole("table").getByRole("button").first().click();
    await expect(page.getByRole("dialog").getByRole("table")).not.toHaveCount(
      0,
    );
    await check("quarter");
    await page.keyboard.press("Escape");
    await mainOf(page).getByRole("tab", { name: "All chains" }).click();
    await expect(mainOf(page).getByRole("table")).toBeVisible();
    await check("all chains");
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("export");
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
  await tabTo(/^Open example$/);
  await press("Enter");
  await expect(page.getByTestId("example-bar")).toBeVisible();
  await tabTo(/^Lots vs\. price$/);
  await press("Enter");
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
