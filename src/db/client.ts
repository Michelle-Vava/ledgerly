import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { ensureJournal, installJournalGuards } from "./journal-repository";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/** Where the app keeps its data unless LEDGERLY_DB_PATH says otherwise. */
export const DEFAULT_DB_PATH = path.join(process.cwd(), "data", "ledgerly.db");

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

/**
 * Opens (and creates if needed) a SQLite database and brings its schema up
 * to date. Pass ":memory:" for a throwaway database in tests.
 */
export function openDatabase(file: string = process.env.LEDGERLY_DB_PATH ?? DEFAULT_DB_PATH): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });

  const sqlite = new Database(file);
  // SQLite leaves foreign keys off by default; the schema relies on them.
  sqlite.pragma("foreign_keys = ON");
  if (file !== ":memory:") {
    // Write-ahead logging lets the app read while a write is in progress.
    sqlite.pragma("journal_mode = WAL");
  }

  const db = drizzle({ client: sqlite, schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  // The journal is append-only at the database level, and a ledger from before
  // the journal existed gets one started from its current data.
  installJournalGuards(db);
  ensureJournal(db);
  return db;
}
