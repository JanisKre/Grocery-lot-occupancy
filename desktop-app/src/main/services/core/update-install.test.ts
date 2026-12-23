import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: {} }));
vi.mock("electron-updater", () => ({ autoUpdater: {} }));

import { isNsisInstall } from "./update.service";

describe("which Windows install updates itself", () => {
  const dir = join("C:", "Programs", "Grocery Lot Occupancy");
  const uninstaller = join(dir, "Uninstall Grocery Lot Occupancy.exe");

  it("the one from the NSIS installer, known by its uninstaller", () => {
    const exists = (path: string): boolean => path === uninstaller;
    expect(isNsisInstall(dir, "Grocery Lot Occupancy", exists)).toBe(true);
  });

  it("not the MSI package, which has none", () => {
    expect(isNsisInstall(dir, "Grocery Lot Occupancy", () => false)).toBe(
      false,
    );
  });
});
