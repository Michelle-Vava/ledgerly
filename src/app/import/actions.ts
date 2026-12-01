"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { recordImport, saveImportProfile, undoImport as undoBatch } from "@/db/import-repository";
import { LedgerValidationError } from "@/db/repository";
import { parseStoredMapping, toTransactions, type ImportMapping } from "@/domain/csv-import";
import { getWritableDb, getWriter } from "@/server/db";
import { analyzeImport, type AnalyzedRow } from "@/server/import";
import type { RowError } from "@/domain/csv-import";
import type { CurrencyCode } from "@/lib/money";

export type PreviewState =
  | { status: "idle" }
  | { status: "error"; error: string }
  | { status: "ready"; currency: CurrencyCode; accountName: string; rows: AnalyzedRow[]; errors: RowError[] };

export type ImportState =
  | { status: "idle" }
  | { status: "error"; error: string }
  | { status: "done"; imported: number; skipped: number; batchId: string; accountId: string };

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

function readMapping(formData: FormData): ImportMapping | null {
  return parseStoredMapping(text(formData, "mapping"));
}

/** Parses and checks the file without saving anything. */
export async function previewImport(_prev: PreviewState, formData: FormData): Promise<PreviewState> {
  const mapping = readMapping(formData);
  if (!mapping) return { status: "error", error: "The column mapping is incomplete." };
  const analysis = analyzeImport(await getWritableDb(), text(formData, "accountId"), text(formData, "csv"), mapping);
  if (!analysis.ok) return { status: "error", error: analysis.error };
  return { status: "ready", currency: analysis.account.currency, accountName: analysis.account.name, rows: analysis.rows, errors: analysis.errors };
}

/**
 * Imports the rows the user kept. The file is analysed again from scratch,
 * so duplicates are re-checked against the ledger as it is now; a row that
 * became a duplicate since the preview (say, from another tab) is skipped.
 */
export async function runImport(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const mapping = readMapping(formData);
  if (!mapping) return { status: "error", error: "The column mapping is incomplete." };
  const accountId = text(formData, "accountId");
  const { db, actor } = await getWriter();
  const analysis = analyzeImport(db, accountId, text(formData, "csv"), mapping);
  if (!analysis.ok) return { status: "error", error: analysis.error };

  let excluded: Set<number>;
  try {
    const parsed: unknown = JSON.parse(text(formData, "excluded") || "[]");
    excluded = new Set(Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n)) : []);
  } catch {
    return { status: "error", error: "The row selection could not be read. Preview again." };
  }

  const chosen = analysis.rows.filter((r) => !excluded.has(r.line) && r.duplicateOf === null);
  const skipped = analysis.rows.length - chosen.length;
  if (chosen.length === 0) return { status: "error", error: "There is nothing new to import." };

  const now = new Date().toISOString();
  const categoryByLine = new Map(chosen.map((r) => [r.line, r.categoryId]));
  const transactions = toTransactions(chosen, accountId, { newId: () => `tx_${randomUUID()}`, now }, (_tx, row) => categoryByLine.get(row.line) ?? null);

  const batchId = `imp_${randomUUID()}`;
  const fileName = text(formData, "fileName").slice(0, 200) || "import.csv";
  try {
    recordImport(
      db,
      {
        id: batchId,
        accountId,
        fileName,
        duplicateCount: analysis.rows.filter((r) => r.duplicateOf !== null).length,
        errorCount: analysis.errors.length,
        createdAt: now,
      },
      transactions,
      { ...actor, label: `Imported ${fileName}` },
    );
  } catch (error) {
    if (error instanceof LedgerValidationError) return { status: "error", error: error.problems.flatMap((p) => p.errors).slice(0, 3).join(" ") };
    throw error;
  }
  saveImportProfile(db, accountId, mapping, now);
  refresh();
  return { status: "done", imported: transactions.length, skipped, batchId, accountId };
}

export async function undoImport(formData: FormData): Promise<void> {
  try {
    undoBatch(await getWritableDb(), text(formData, "batchId"));
  } catch (error) {
    // Reconciled rows are locked; leave the batch as it is.
    if (!(error instanceof LedgerValidationError)) throw error;
  }
  refresh();
}
