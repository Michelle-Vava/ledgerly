/**
 * Where data lives on disk, and the open database handles.
 *
 *   <data>/app.db                 users, households, sessions, invitations
 *   <data>/households/<id>.db     one ledger per household
 *
 * <data> is LEDGERLY_DATA_DIR, or ./data. Handles are kept on globalThis so
 * development reloads reuse them instead of opening more.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { openAppDatabase, type AppDb } from "@/db/app-client";
import { openDatabase, type Db } from "@/db/client";

const holder = globalThis as unknown as { ledgerlyApp?: AppDb; ledgerlyHouseholds?: Map<string, Db> };

export function dataDir(): string {
  return path.resolve(process.env.LEDGERLY_DATA_DIR ?? path.join(process.cwd(), "data"));
}

export function getAppDb(): AppDb {
  holder.ledgerlyApp ??= openAppDatabase(path.join(dataDir(), "app.db"));
  return holder.ledgerlyApp;
}

const HOUSEHOLD_ID = /^hh_[a-z0-9-]{8,64}$/;

/** The ledger file for a household. Ids are validated so a crafted id can't escape the folder. */
export function householdDbPath(householdId: string): string {
  if (!HOUSEHOLD_ID.test(householdId)) throw new RangeError(`Invalid household id: ${householdId}`);
  return path.join(dataDir(), "households", `${householdId}.db`);
}

export function openHouseholdDb(householdId: string): Db {
  holder.ledgerlyHouseholds ??= new Map();
  let db = holder.ledgerlyHouseholds.get(householdId);
  if (!db) {
    db = openDatabase(householdDbPath(householdId));
    holder.ledgerlyHouseholds.set(householdId, db);
  }
  return db;
}

/** Closes and forgets a household's handle (tests, and before replacing its file). */
export function closeHouseholdDb(householdId: string): void {
  const db = holder.ledgerlyHouseholds?.get(householdId);
  if (db) {
    db.$client.close();
    holder.ledgerlyHouseholds!.delete(householdId);
  }
}

/**
 * The single-user ledger from before households existed (data/ledgerly.db).
 * The first household created adopts it, so upgrading keeps every
 * transaction. better-sqlite3's online backup copies it safely, write-ahead
 * log included, which a plain file copy would not.
 */
export async function adoptLegacyLedger(householdId: string): Promise<boolean> {
  const legacy = path.join(dataDir(), "ledgerly.db");
  const target = householdDbPath(householdId);
  if (!fs.existsSync(legacy) || fs.existsSync(target)) return false;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const source = new Database(legacy, { readonly: true });
  try {
    await source.backup(target);
  } finally {
    source.close();
  }
  return true;
}
