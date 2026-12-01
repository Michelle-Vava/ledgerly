/**
 * The current household's ledger database, for the signed-in user.
 *
 *   getDb()           any member (pages and other reads)
 *   getWritableDb()   editors and owners (every change to money)
 *   getWritableDb("owner")   owners only (restores, deleting everything)
 *
 * Both resolve the session first, so code that reaches the database has
 * already been authorized for that household and nothing else.
 */
import type { Db } from "@/db/client";
import type { Role } from "@/domain/auth";
import { requireRole, requireSession } from "./session";
import { openHouseholdDb } from "./storage";

export async function getDb(): Promise<Db> {
  const session = await requireSession();
  return openHouseholdDb(session.household.id);
}

export async function getWritableDb(minimum: Role = "editor"): Promise<Db> {
  const session = await requireRole(minimum);
  return openHouseholdDb(session.household.id);
}

/**
 * The writable database plus who is writing, so journal entries record the
 * person behind each change ("Sam edited Corner Pantry").
 */
export async function getWriter(minimum: Role = "editor"): Promise<{ db: Db; actor: { actorId: string; actorName: string } }> {
  const session = await requireRole(minimum);
  return { db: openHouseholdDb(session.household.id), actor: { actorId: session.user.id, actorName: session.user.name } };
}
