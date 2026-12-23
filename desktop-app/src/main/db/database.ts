import Database from "better-sqlite3";
import { app } from "electron";
import { join } from "node:path";

/**
 * The app's database: watchlists, image series, imported prices, the study
 * record, conversations and settings. One local SQLite file in the user data
 * folder, no server. Everything that can be fetched again is kept apart, in
 * `cache-database.ts`.
 */

export const DATABASE_FILE = "lot-occupancy.db";
export const SCHEMA_VERSION = 4;

/**
 * Counts on the lot of each store's images, derived from their vehicles for
 * the outline named in `outline` (a hash). Written when they are read, and
 * dropped with every change to the images (image-series.repo.ts).
 */
const LOT_COUNTS = `
  CREATE TABLE lot_counts (
    watchlist_id TEXT NOT NULL,
    store_id     TEXT NOT NULL,
    outline      TEXT NOT NULL,
    data         TEXT NOT NULL,
    PRIMARY KEY (watchlist_id, store_id),
    FOREIGN KEY (watchlist_id, store_id)
      REFERENCES stores(watchlist_id, id) ON DELETE CASCADE
  );
`;

/**
 * Figures the chains reported. info: OutcomeSeriesInfo as JSON; points:
 * OutcomePoint[] as JSON (outcomes.repo.ts). Replaced as a whole.
 */
const OUTCOMES = `
  CREATE TABLE outcomes (
    ticker  TEXT NOT NULL,
    measure TEXT NOT NULL,
    info    TEXT NOT NULL,
    points  TEXT NOT NULL,
    PRIMARY KEY (ticker, measure)
  );
`;

const SCHEMA = `
  CREATE TABLE watchlists (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    synthetic  INTEGER NOT NULL DEFAULT 0
  );

  -- One row per store, so a job over thousands of stores changes one row
  -- at a time. data: Store (shared/types/store.ts) as JSON.
  CREATE TABLE stores (
    watchlist_id TEXT NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
    id           TEXT NOT NULL,
    data         TEXT NOT NULL,
    PRIMARY KEY (watchlist_id, id)
  );

  -- The point a store's images were found around, and when.
  CREATE TABLE image_series (
    watchlist_id  TEXT NOT NULL,
    store_id      TEXT NOT NULL,
    lat           REAL NOT NULL,
    lon           REAL NOT NULL,
    discovered_at TEXT,
    PRIMARY KEY (watchlist_id, store_id),
    FOREIGN KEY (watchlist_id, store_id)
      REFERENCES stores(watchlist_id, id) ON DELETE CASCADE
  );

  -- One row per archived image. data: Scene (shared/image-series.ts) as
  -- JSON; vehicles: the packed detections (image-series/box-codec.ts).
  CREATE TABLE scenes (
    watchlist_id TEXT NOT NULL,
    store_id     TEXT NOT NULL,
    scene_key    TEXT NOT NULL,
    data         TEXT NOT NULL,
    vehicles     BLOB,
    PRIMARY KEY (watchlist_id, store_id, scene_key),
    FOREIGN KEY (watchlist_id, store_id)
      REFERENCES stores(watchlist_id, id) ON DELETE CASCADE
  );

  -- A person's review of an image; survives a recount.
  CREATE TABLE scene_reviews (
    watchlist_id TEXT NOT NULL,
    store_id     TEXT NOT NULL,
    scene_key    TEXT NOT NULL,
    data         TEXT NOT NULL,
    PRIMARY KEY (watchlist_id, store_id, scene_key),
    FOREIGN KEY (watchlist_id, store_id)
      REFERENCES stores(watchlist_id, id) ON DELETE CASCADE
  );

  -- Price series the user imported or fetched. info: PriceSeriesInfo as
  -- JSON; points: [day, close][] as JSON. A series is replaced as a whole.
  CREATE TABLE prices (
    symbol TEXT NOT NULL,
    role   TEXT NOT NULL CHECK (role IN ('chain', 'market')),
    info   TEXT NOT NULL,
    points TEXT NOT NULL,
    PRIMARY KEY (symbol, role)
  );

  -- The report chosen where several fit a quarter.
  CREATE TABLE announcement_picks (
    ticker     TEXT NOT NULL,
    period_end TEXT NOT NULL,
    accession  TEXT NOT NULL,
    PRIMARY KEY (ticker, period_end)
  );

  -- The study's permanent record (StudyEvent): entries are only added.
  CREATE TABLE study_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT NOT NULL,
    at          TEXT NOT NULL,
    tickers     TEXT NOT NULL,
    app_version TEXT NOT NULL
  );
  CREATE TRIGGER study_events_no_update BEFORE UPDATE ON study_events
    BEGIN SELECT RAISE(ABORT, 'study_events is append-only'); END;
  CREATE TRIGGER study_events_no_delete BEFORE DELETE ON study_events
    BEGIN SELECT RAISE(ABORT, 'study_events is append-only'); END;

  -- data: ChatMessage[] as JSON.
  CREATE TABLE conversations (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    data       TEXT NOT NULL
  );

  -- Every request sent to an AI provider (shared/ai-log.ts).
  CREATE TABLE ai_log (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    at                  TEXT NOT NULL,
    feature             TEXT NOT NULL,
    provider            TEXT NOT NULL,
    model               TEXT NOT NULL,
    endpoint_host       TEXT NOT NULL,
    local               INTEGER NOT NULL,
    status              TEXT NOT NULL,
    duration_ms         INTEGER NOT NULL,
    request_chars       INTEGER NOT NULL,
    response_chars      INTEGER NOT NULL,
    error               TEXT,
    resolved_model      TEXT,
    input_tokens        INTEGER,
    output_tokens       INTEGER,
    cached_input_tokens INTEGER,
    prompt_id           TEXT,
    prompt_hash         TEXT,
    request             TEXT NOT NULL,
    response            TEXT NOT NULL
  );

  -- Settings as JSON, and secrets encrypted by the system's key store.
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

let db: Database.Database | null = null;
let openings = 0;

export function databasePath(): string {
  return join(app.getPath("userData"), DATABASE_FILE);
}

export function getDb(): Database.Database {
  if (!db) {
    db = openDatabase(databasePath());
    openings++;
  }
  return db;
}

/**
 * Opens or creates the database at `path`. A file written by a newer
 * version of the app is refused and left untouched.
 */
export function openDatabase(path: string): Database.Database {
  const database = new Database(path);
  try {
    const version = Number(database.pragma("user_version", { simple: true }));
    if (version > SCHEMA_VERSION) {
      throw new Error(
        `Database schema ${version} is newer than this app supports (${SCHEMA_VERSION})`,
      );
    }
    database.pragma("journal_mode = WAL");
    database.pragma("foreign_keys = ON");
    // The schema of a file is data too (a restored backup brings its own):
    // triggers, views and defaults in it may not call functions with side
    // effects or read through virtual tables.
    database.pragma("trusted_schema = OFF");
    if (version < SCHEMA_VERSION) {
      database.transaction(() => {
        if (version === 0) database.exec(SCHEMA);
        if (version < 2) database.exec(LOT_COUNTS);
        // The jump a study event is about (StudyEvent.jump) as JSON.
        if (version < 3)
          database.exec("ALTER TABLE study_events ADD COLUMN jump TEXT");
        if (version < 4) database.exec(OUTCOMES);
        database.pragma(`user_version = ${SCHEMA_VERSION}`);
      })();
    }
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

/**
 * Changes with every write to the database (settings and logs included) and
 * with every opening of it.
 */
export function databaseVersion(): { opening: number; changes: number } {
  const changes = getDb().prepare("SELECT total_changes()").pluck().get();
  return { opening: openings, changes: Number(changes) };
}

export function closeDb(): void {
  db?.close();
  db = null;
}

/** A stored JSON text; null when it is damaged. */
export function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
