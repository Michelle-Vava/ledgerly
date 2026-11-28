import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./app-schema";

export type AppDb = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

export const APP_MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle-app");

/** Opens the control-plane database and brings its schema up to date. ":memory:" for tests. */
export function openAppDatabase(file: string): AppDb {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("foreign_keys = ON");
  if (file !== ":memory:") sqlite.pragma("journal_mode = WAL");
  const db = drizzle({ client: sqlite, schema });
  migrate(db, { migrationsFolder: APP_MIGRATIONS_FOLDER });
  return db;
}
