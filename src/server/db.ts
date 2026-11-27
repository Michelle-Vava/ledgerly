import { openDatabase, type Db } from "@/db/client";

/*
 * One connection for the whole server process. In development, Next.js
 * re-evaluates modules on every edit; keeping the connection on globalThis
 * stops each reload from opening another handle to the same file.
 */
const holder = globalThis as unknown as { ledgerlyDb?: Db };

export function getDb(): Db {
  holder.ledgerlyDb ??= openDatabase();
  return holder.ledgerlyDb;
}
