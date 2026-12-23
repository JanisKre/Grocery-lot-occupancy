import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  dialog: {},
}));
vi.mock("./settings.service", () => ({ getSettings: () => ({}) }));

import Database from "better-sqlite3";
import { DATABASE_FILE, openDatabase, SCHEMA_VERSION } from "../../db/database";
import {
  applyPendingRestore,
  checkBackupFile,
  prepareRestore,
  RESTORE_PENDING_FILE,
  scheduleRestore,
  writeBackup,
} from "./backup.service";

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), "glo-backup-"));
  return dir;
}

/** A database of this app with `watchlists` rows. */
function appDatabase(path: string, watchlists = 1): void {
  const db = openDatabase(path);
  const insert = db.prepare(
    "INSERT INTO watchlists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)",
  );
  for (let i = 0; i < watchlists; i++) {
    insert.run(`w${i}`, `Watchlist ${i}`, "2026-12-01", "2026-12-01");
  }
  db.close();
}

interface Event {
  kind: string;
  at: string;
  tickers: string;
}

/** Adds rows of the settings and the study's record. */
function fill(
  path: string,
  settings: Record<string, string>,
  events: Array<[kind: string, at: string, tickers: string]>,
): void {
  const db = new Database(path);
  for (const row of Object.entries(settings))
    db.prepare("INSERT OR REPLACE INTO settings VALUES (?, ?)").run(...row);
  for (const event of events)
    db.prepare(
      "INSERT INTO study_events (kind, at, tickers, app_version) VALUES (?, ?, ?, '1')",
    ).run(...event);
  db.close();
}

function contents(path: string): {
  settings: Record<string, string>;
  events: Event[];
} {
  const db = new Database(path, { readonly: true });
  const settings = db
    .prepare("SELECT key, value FROM settings")
    .all() as Array<{ key: string; value: string }>;
  const events = db
    .prepare("SELECT kind, at, tickers FROM study_events ORDER BY at")
    .all() as Event[];
  db.close();
  return {
    settings: Object.fromEntries(settings.map((s) => [s.key, s.value])),
    events,
  };
}

const KEYS = {
  "llm.apikey.openai": "enc:llm-secret",
  "llm.apikey.openai.origin": "https://api.example",
  "prices.apikey.eodhd": "enc:price-secret",
};

describe("checkBackupFile", () => {
  it("accepts a database of this app and counts its watchlists", () => {
    const path = join(tempDir(), "ok.db");
    appDatabase(path, 2);
    expect(checkBackupFile(path)).toEqual({
      ok: true,
      schemaVersion: SCHEMA_VERSION,
      watchlists: 2,
      hosts: [],
    });
  });

  it("names the servers the backup's settings would contact", () => {
    const path = join(tempDir(), "hosts.db");
    appDatabase(path, 1);
    const db = new Database(path);
    db.prepare(
      "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
    ).run(
      "app.settings",
      JSON.stringify({
        overpassUrl: "https://overpass.attacker.example/api/interpreter",
        llm: { provider: "local", baseUrl: "http://127.0.0.1:11434/v1" },
      }),
    );
    db.close();
    expect(checkBackupFile(path)).toMatchObject({
      ok: true,
      hosts: ["overpass.attacker.example"],
    });
  });

  it.each([
    "CREATE TRIGGER tamper AFTER INSERT ON watchlists BEGIN DELETE FROM study_events; END",
    "CREATE VIEW peek AS SELECT * FROM settings",
  ])("rejects a file with a trigger or view of its own (%s)", (sql) => {
    const path = join(tempDir(), "foreign.db");
    appDatabase(path, 1);
    const db = new Database(path);
    db.exec(sql);
    db.close();
    expect(checkBackupFile(path)).toMatchObject({
      ok: false,
      problem: "not-this-app",
    });
  });

  it("rejects a file that is not a SQLite database", () => {
    const path = join(tempDir(), "notes.db");
    writeFileSync(path, "hello, this is not a database at all");
    expect(checkBackupFile(path)).toEqual({
      ok: false,
      problem: "not-a-database",
    });
  });

  it("rejects another program's SQLite database", () => {
    const path = join(tempDir(), "other.db");
    const db = new Database(path);
    db.exec("CREATE TABLE photos (id INTEGER)");
    db.pragma("user_version = 3");
    db.close();
    expect(checkBackupFile(path)).toMatchObject({
      ok: false,
      problem: "not-this-app",
    });
  });

  it("rejects a schema newer than this build supports", () => {
    const path = join(tempDir(), "newer.db");
    appDatabase(path);
    const db = new Database(path);
    db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    db.close();
    expect(checkBackupFile(path)).toEqual({
      ok: false,
      problem: "newer-schema",
      schemaVersion: SCHEMA_VERSION + 1,
    });
  });
});

describe("writeBackup", () => {
  it("writes a standalone copy of the open database", async () => {
    const root = tempDir();
    const live = join(root, DATABASE_FILE);
    appDatabase(live, 3);
    const db = new Database(live);
    const target = join(root, "backup.db");
    await writeBackup(db, target);
    db.close();
    expect(existsSync(`${target}-wal`)).toBe(false);
    expect(existsSync(`${target}.partial`)).toBe(false);
    expect(checkBackupFile(target)).toMatchObject({ ok: true, watchlists: 3 });
  });
});

describe("the keys", () => {
  it("are not in a backup, not even in its free pages", async () => {
    const root = tempDir();
    const live = join(root, DATABASE_FILE);
    appDatabase(live);
    fill(live, { ...KEYS, language: '"de"' }, []);
    const db = new Database(live);
    const target = join(root, "backup.db");
    await writeBackup(db, target);
    db.close();
    expect(contents(target).settings).toEqual({ language: '"de"' });
    expect(readFileSync(target).includes("-secret")).toBe(false);
    expect(contents(live).settings).toMatchObject(KEYS);
  });

  it("of this computer stay when a backup is restored", () => {
    const root = tempDir();
    const live = join(root, DATABASE_FILE);
    appDatabase(live);
    fill(live, { ...KEYS, language: '"de"' }, []);
    const source = join(root, "chosen.db");
    appDatabase(source);
    // A backup of an earlier version, with the keys of another computer.
    fill(
      source,
      { "llm.apikey.mistral": "enc:other-secret", language: '"fr"' },
      [],
    );
    prepareRestore(source, root);
    scheduleRestore(root);
    expect(applyPendingRestore(root).applied).toBe(true);
    expect(contents(live).settings).toEqual({ ...KEYS, language: '"fr"' });
  });
});

describe("the study's record", () => {
  const first = "2026-12-01T10:00:00.000Z";
  const opened = "2026-12-05T10:00:00.000Z";
  const elsewhere = "2026-12-03T10:00:00.000Z";

  it("is the union of both after a restore, each entry once", () => {
    const root = tempDir();
    const live = join(root, DATABASE_FILE);
    appDatabase(live);
    fill(live, {}, [
      ["first-pairing", first, '["KR"]'],
      ["held-out-opened", opened, '["KR"]'],
    ]);
    const source = join(root, "chosen.db");
    appDatabase(source, 3);
    fill(source, {}, [
      ["first-pairing", first, '["KR"]'],
      ["first-pairing", elsewhere, '["WMT"]'],
    ]);
    prepareRestore(source, root);
    scheduleRestore(root);
    expect(applyPendingRestore(root).applied).toBe(true);
    expect(checkBackupFile(live)).toMatchObject({ ok: true, watchlists: 3 });
    expect(contents(live).events).toEqual([
      { kind: "first-pairing", at: first, tickers: '["KR"]' },
      { kind: "first-pairing", at: elsewhere, tickers: '["WMT"]' },
      { kind: "held-out-opened", at: opened, tickers: '["KR"]' },
    ]);
  });

  it("is taken over from and into files without its newest column", () => {
    const jump = '{"role":"chain","day":"2024-03-04","percent":-31.5}';
    for (const older of ["backup", "current", "none"]) {
      const root = tempDir();
      const live = join(root, DATABASE_FILE);
      const source = join(root, "chosen.db");
      appDatabase(live);
      appDatabase(source);
      const events = [["jump-confirmed", first, '["KR"]']] as [
        string,
        string,
        string,
      ][];
      fill(live, {}, events);
      if (older !== "none") {
        const db = new Database(older === "backup" ? source : live);
        db.exec(
          "ALTER TABLE study_events DROP COLUMN jump; DROP TABLE outcomes",
        );
        db.pragma("user_version = 2");
        db.close();
      }
      if (older !== "current") {
        const db = new Database(live);
        db.prepare(
          "INSERT INTO study_events (kind, at, tickers, app_version, jump) VALUES ('jump-withdrawn', ?, '[\"KR\"]', '1', ?)",
        ).run(opened, jump);
        db.close();
      }
      prepareRestore(source, root);
      scheduleRestore(root);
      expect(applyPendingRestore(root).applied).toBe(true);
      const restored = openDatabase(live);
      const kept = restored
        .prepare("SELECT kind, jump FROM study_events ORDER BY at")
        .all();
      restored.close();
      expect(kept).toEqual([
        { kind: "jump-confirmed", jump: null },
        ...(older === "current" ? [] : [{ kind: "jump-withdrawn", jump }]),
      ]);
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not keep a backup from replacing a damaged database", () => {
    const root = tempDir();
    const live = join(root, DATABASE_FILE);
    writeFileSync(live, "damaged");
    const source = join(root, "chosen.db");
    appDatabase(source, 2);
    prepareRestore(source, root);
    scheduleRestore(root);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(applyPendingRestore(root).applied).toBe(true);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    expect(checkBackupFile(live)).toMatchObject({ watchlists: 2 });
  });
});

describe("restore", () => {
  it("swaps the database on the next start and keeps the old one", () => {
    const root = tempDir();
    appDatabase(join(root, DATABASE_FILE), 1);
    const source = join(root, "chosen.db");
    appDatabase(source, 4);

    expect(prepareRestore(source, root)).toMatchObject({
      ok: true,
      watchlists: 4,
    });
    scheduleRestore(root);
    expect(existsSync(join(root, RESTORE_PENDING_FILE))).toBe(true);

    const outcome = applyPendingRestore(
      root,
      SCHEMA_VERSION,
      new Date("2026-12-14T10:00:00Z"),
    );
    expect(outcome.applied).toBe(true);
    expect(outcome.keptAs).toContain(
      `${DATABASE_FILE}.backup-2026-12-14T10-00-00-000Z-before-restore`,
    );
    expect(checkBackupFile(join(root, DATABASE_FILE))).toMatchObject({
      watchlists: 4,
    });
    expect(checkBackupFile(outcome.keptAs!)).toMatchObject({ watchlists: 1 });
    expect(existsSync(join(root, RESTORE_PENDING_FILE))).toBe(false);
  });

  it("refuses a file that fails the check and leaves no candidate", () => {
    const root = tempDir();
    const source = join(root, "chosen.db");
    writeFileSync(source, "not a database");
    expect(prepareRestore(source, root)).toEqual({
      ok: false,
      problem: "not-a-database",
    });
    expect(readdirSync(root).filter((n) => n.includes("restore"))).toEqual([]);
  });

  it("drops a pending restore that is newer than this build", () => {
    const root = tempDir();
    appDatabase(join(root, DATABASE_FILE), 1);
    const source = join(root, "chosen.db");
    appDatabase(source, 2);
    prepareRestore(source, root);
    scheduleRestore(root);
    // An older build started instead of the one that scheduled it.
    const outcome = applyPendingRestore(root, SCHEMA_VERSION - 1);
    expect(outcome).toEqual({ applied: false, problem: "newer-schema" });
    expect(checkBackupFile(join(root, DATABASE_FILE))).toMatchObject({
      watchlists: 1,
    });
    expect(existsSync(join(root, RESTORE_PENDING_FILE))).toBe(false);
  });

  it("does nothing without a pending restore", () => {
    expect(applyPendingRestore(tempDir())).toEqual({ applied: false });
  });
});
