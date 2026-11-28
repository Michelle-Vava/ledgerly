/** Creating a household: the control-plane row plus its own ledger file. */
import { randomUUID } from "node:crypto";
import { createHousehold } from "@/db/auth-repository";
import { insertCategories, listCategories } from "@/db/repository";
import { defaultCategories } from "@/domain/default-categories";
import { adoptLegacyLedger, getAppDb, openHouseholdDb } from "./storage";

export function newHouseholdId(): string {
  return `hh_${randomUUID()}`;
}

/**
 * Creates a household owned by `userId` and prepares its ledger. The very
 * first household on a server adopts the old single-user ledger
 * (data/ledgerly.db) if there is one, so upgrading loses nothing; any other
 * starts empty with the starter categories.
 */
export async function setUpHousehold(name: string, userId: string, options: { adoptLegacy: boolean }): Promise<string> {
  const id = newHouseholdId();
  createHousehold(getAppDb(), { id, name, createdAt: new Date().toISOString() }, userId);
  if (options.adoptLegacy) await adoptLegacyLedger(id);
  const db = openHouseholdDb(id);
  if (listCategories(db).length === 0) insertCategories(db, defaultCategories());
  return id;
}
