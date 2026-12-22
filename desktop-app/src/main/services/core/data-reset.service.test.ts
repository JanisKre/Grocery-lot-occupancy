import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: {} }));

import {
  applyPendingDataReset,
  dataResetTargets,
  isDataResetPending,
  RESET_MARKER_FILE,
  scheduleDataReset,
} from "./data-reset.service";

const dirs: string[] = [];
function userData(): string {
  const dir = mkdtempSync(join(tmpdir(), "glo-reset-"));
  dirs.push(dir);
  for (const file of [
    "lot-occupancy.db",
    "lot-occupancy.db-wal",
    "lot-occupancy.db-shm",
    "lot-occupancy.db.backup-2026-11-01T10-00-00-000Z",
    "lot-occupancy-cache.db",
    "lot-occupancy-cache.db-wal",
    "Preferences",
  ]) {
    writeFileSync(join(dir, file), "x");
  }
  for (const folder of ["logs", "models", "Local Storage"]) {
    mkdirSync(join(dir, folder));
    writeFileSync(join(dir, folder, "file"), "x");
  }
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("data reset", () => {
  it("does nothing unless a reset was scheduled", () => {
    const dir = userData();
    expect(applyPendingDataReset(dir)).toEqual({ applied: false, failed: [] });
    expect(existsSync(join(dir, "lot-occupancy.db"))).toBe(true);
  });

  it("removes the database, its backups, caches and logs but keeps the model", () => {
    const dir = userData();
    scheduleDataReset(dir);
    expect(isDataResetPending(dir)).toBe(true);

    expect(applyPendingDataReset(dir)).toEqual({ applied: true, failed: [] });

    for (const gone of [
      "lot-occupancy.db",
      "lot-occupancy.db-wal",
      "lot-occupancy.db-shm",
      "lot-occupancy.db.backup-2026-11-01T10-00-00-000Z",
      "lot-occupancy-cache.db",
      "lot-occupancy-cache.db-wal",
      "logs",
      RESET_MARKER_FILE,
    ]) {
      expect(existsSync(join(dir, gone)), gone).toBe(false);
    }
    expect(existsSync(join(dir, "models", "file"))).toBe(true);
    // Chromium's own files are cleared through the session API instead.
    expect(existsSync(join(dir, "Preferences"))).toBe(true);
  });

  it("only targets the app's own files", () => {
    const dir = userData();
    const names = dataResetTargets(dir).map((path) =>
      path.slice(dir.length + 1),
    );
    expect(names.sort()).toEqual([
      "logs",
      "lot-occupancy-cache.db",
      "lot-occupancy-cache.db-wal",
      "lot-occupancy.db",
      "lot-occupancy.db-shm",
      "lot-occupancy.db-wal",
      "lot-occupancy.db.backup-2026-11-01T10-00-00-000Z",
    ]);
  });
});
