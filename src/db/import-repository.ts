/** Database operations for CSV imports: batches, undo, and saved mappings. */
import { desc, eq, sql } from "drizzle-orm";
import type { ImportMapping } from "@/domain/csv-import";
import { parseStoredMapping } from "@/domain/csv-import";
import type { Transaction } from "@/domain/types";
import type { Db } from "./client";
import { replaceTransactions, type JournalMeta } from "./repository";
import { importBatchItems, importBatches, importProfiles } from "./schema";

export interface ImportBatch {
  id: string;
  accountId: string;
  fileName: string;
  importedCount: number;
  duplicateCount: number;
  errorCount: number;
  createdAt: string;
  /** How many of the imported transactions still exist. */
  remaining: number;
}

/**
 * Writes the imported transactions and the batch record together: either
 * the whole file lands, with its undo record, or nothing does.
 */
export function recordImport(
  db: Db,
  batch: Omit<ImportBatch, "remaining" | "importedCount">,
  rows: readonly Transaction[],
  meta: JournalMeta = { label: `Imported ${batch.fileName}` },
): void {
  db.transaction(() => {
    replaceTransactions(db, [], rows, meta);
    db.insert(importBatches).values({ ...batch, importedCount: rows.length }).run();
    for (let i = 0; i < rows.length; i += 500) {
      db.insert(importBatchItems)
        .values(rows.slice(i, i + 500).map((r) => ({ batchId: batch.id, transactionId: r.id })))
        .run();
    }
  });
}

export function listImportBatches(db: Db, limit = 20): ImportBatch[] {
  return db
    .select({
      id: importBatches.id,
      accountId: importBatches.accountId,
      fileName: importBatches.fileName,
      importedCount: importBatches.importedCount,
      duplicateCount: importBatches.duplicateCount,
      errorCount: importBatches.errorCount,
      createdAt: importBatches.createdAt,
      remaining: sql<number>`(select count(*) from ${importBatchItems} where ${importBatchItems.batchId} = ${importBatches.id})`,
    })
    .from(importBatches)
    .orderBy(desc(importBatches.createdAt))
    .limit(limit)
    .all();
}

/**
 * Removes every transaction an import created that still exists, then the
 * batch itself. Uses the normal replace rules, so it refuses (and changes
 * nothing) if any of them has since been reconciled.
 */
export function undoImport(db: Db, batchId: string): number {
  return db.transaction(() => {
    const ids = db
      .select({ id: importBatchItems.transactionId })
      .from(importBatchItems)
      .where(eq(importBatchItems.batchId, batchId))
      .all()
      .map((r) => r.id);
    if (ids.length > 0) replaceTransactions(db, ids, [], { label: "Undid an import" });
    db.delete(importBatches).where(eq(importBatches.id, batchId)).run();
    return ids.length;
  });
}

export function getImportProfile(db: Db, accountId: string): ImportMapping | null {
  const row = db.select().from(importProfiles).where(eq(importProfiles.accountId, accountId)).get();
  return parseStoredMapping(row?.mapping);
}

export function listImportProfiles(db: Db): Record<string, ImportMapping> {
  const out: Record<string, ImportMapping> = {};
  for (const row of db.select().from(importProfiles).all()) {
    const mapping = parseStoredMapping(row.mapping);
    if (mapping) out[row.accountId] = mapping;
  }
  return out;
}

export function saveImportProfile(db: Db, accountId: string, mapping: ImportMapping, updatedAt: string): void {
  const json = JSON.stringify(mapping);
  db.insert(importProfiles)
    .values({ accountId, mapping: json, updatedAt })
    .onConflictDoUpdate({ target: importProfiles.accountId, set: { mapping: json, updatedAt } })
    .run();
}
