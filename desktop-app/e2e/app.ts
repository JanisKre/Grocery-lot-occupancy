import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import type { GloApi } from "../src/preload";

declare global {
  interface Window {
    api: GloApi;
  }
}

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  /** Uncaught page errors and console errors so far. */
  errors: string[];
  close: () => Promise<void>;
}

export function newProfile(): string {
  return mkdtempSync(join(tmpdir(), "glo-e2e-"));
}

export function removeProfile(userData: string): void {
  // Windows keeps the database file locked for a moment after the exit.
  rmSync(userData, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 200,
  });
}

/**
 * Starts the built app on a temporary profile (see GLO_E2E_USER_DATA), in
 * English and without network: every host name fails to resolve, for the
 * window and for the main process. With `userData`, it starts on that
 * profile and `close` keeps it, so a test can restart the app on the same
 * data (the caller removes it).
 */
export async function launchApp(
  options: {
    userData?: string;
    /** Null: leave the stored settings as they are. */
    language?: "en" | "de" | "fr" | null;
  } = {},
): Promise<LaunchedApp> {
  const { language = "en" } = options;
  const userData = options.userData ?? newProfile();
  const args = [
    "out/main/index.cjs",
    "--disable-gpu",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    // A proxy would resolve the names itself.
    "--no-proxy-server",
  ];
  // GitHub's Linux runners lack the setuid chrome-sandbox helper; packaged
  // builds keep the sandbox.
  if (process.platform === "linux" && process.env.CI) args.push("--no-sandbox");
  // Locally the window stays hidden unless GLO_E2E_SHOW=1, so a run does
  // not jump in front of other work (see GLO_E2E_HIDDEN in the main
  // process). CI keeps it shown: nobody sits at a runner, and under xvfb a
  // hidden window kept light-theme text colours in the dark-mode axe checks.
  const hidden = process.env["GLO_E2E_SHOW"] !== "1" && !process.env.CI;
  // ELECTRON_RUN_AS_NODE would start Node instead of the app; the renderer
  // URL would point the build at a dev server.
  const env = Object.fromEntries(
    Object.entries({
      ...process.env,
      GLO_E2E_USER_DATA: userData,
      ...(hidden ? { GLO_E2E_HIDDEN: "1" } : {}),
    }).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        entry[0] !== "ELECTRON_RUN_AS_NODE" &&
        entry[0] !== "ELECTRON_RENDERER_URL",
    ),
  );
  const app = await electron.launch({ args, env });
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`page: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Without network no map tile loads; the browser reports each one.
    if (
      text.startsWith("Failed to load resource") &&
      message.location().url.startsWith("https://")
    )
      return;
    errors.push(`console: ${text}`);
  });
  // The app follows the system's language at its first start.
  if (language) {
    await page.waitForFunction(() => "api" in window);
    await page.evaluate(
      (value) => window.api.setSettings({ language: value }),
      language,
    );
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
  }
  await expect(mainOf(page)).toBeVisible();
  return {
    app,
    page,
    errors,
    close: async () => {
      await app.close();
      if (options.userData == null) removeProfile(userData);
    },
  };
}

/** The page's content; the sidebar's frame is a `main` around it. */
export const mainOf = (page: Page): Locator => page.getByRole("main").last();

/** Opens a page of the sidebar. */
export async function openPage(
  page: Page,
  name: "Result" | "Stores" | "Settings",
): Promise<void> {
  await page.getByRole("link", { name, exact: true }).click();
}

/** Opens the synthetic example from the start screen. */
export async function openExample(page: Page): Promise<void> {
  await mainOf(page).getByRole("button", { name: "See the example" }).click();
  await expect(page.getByTestId("example-bar")).toBeVisible();
}

/**
 * Opens what the Result page keeps folded: statistics, every quarter, the
 * settings, the export and the sources.
 */
export async function openDetails(page: Page): Promise<void> {
  const fold = mainOf(page).getByRole("button", {
    name: /^Details and calculation/,
  });
  await expect(fold).toBeVisible();
  if ((await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
}

/** Shows every chain of the store list side by side. */
export async function showAllChains(page: Page): Promise<void> {
  await choose(
    page,
    mainOf(page).getByRole("combobox", { name: "Chain" }),
    "All chains",
  );
}

/** Opens a watchlist file through the watchlist menu and the system's dialog. */
export async function openWatchlistFile(
  { app, page }: Pick<LaunchedApp, "app" | "page">,
  path: string,
): Promise<void> {
  await answerOpenDialog(app, path);
  await page.getByRole("button", { name: /switch store list/ }).click();
  await page.getByRole("option", { name: "Open store list file" }).click();
}

/** Picks an entry of a `SelectField`. */
export async function choose(
  page: Page,
  field: Locator,
  option: string | RegExp,
): Promise<void> {
  await field.click();
  await page.getByRole("option", { name: option }).click();
}

/** Answers the next save dialogs with `path`; null cancels them. */
export async function answerSaveDialog(
  app: ElectronApplication,
  path: string | null,
): Promise<void> {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({
      canceled: filePath == null,
      filePath: filePath ?? "",
    });
  }, path);
}

/** Answers the next open dialogs with `path`. */
export async function answerOpenDialog(
  app: ElectronApplication,
  path: string,
): Promise<void> {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [filePath],
    });
  }, path);
}

/** The Result page never offers two next steps of the same weight. */
export async function expectAtMostOneMainButton(page: Page): Promise<void> {
  await expect(page.getByTestId("question")).toBeVisible();
  await expect(page.getByRole("region", { name: "Answer" })).toBeVisible();
  const buttons = await page
    .locator('button[data-slot="button"][data-variant="default"]')
    .filter({ visible: true })
    .allInnerTexts();
  expect(buttons.length, buttons.join(", ")).toBeLessThanOrEqual(1);
}

/**
 * Answers the main process's own questions (native message boxes) from now
 * on: true chooses the button that goes ahead, false cancels.
 */
export async function answerNativeQuestions(
  app: ElectronApplication,
  goAhead: boolean,
): Promise<void> {
  await app.evaluate(
    ({ dialog }, response) => {
      dialog.showMessageBox = async () => ({
        response,
        checkboxChecked: false,
      });
    },
    goAhead ? 1 : 0,
  );
}
