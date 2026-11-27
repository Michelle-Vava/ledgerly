/**
 * The single place where an uploaded CSV is analysed. Both the preview and
 * the final import call this, so what the user approved is exactly what the
 * server re-derives, from the raw file, before writing anything.
 */
import { listRules } from "@/db/category-repository";
import { listAccounts, listCategories, listTransactions } from "@/db/repository";
import type { Db } from "@/db/client";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  findDuplicates,
  parseRows,
  type ImportMapping,
  type ParsedRow,
  type RowError,
} from "@/domain/csv-import";
import { findMatchingRule } from "@/domain/rules";
import type { Account, Transaction } from "@/domain/types";
import { CsvError, parseCsv } from "@/lib/csv";

export interface AnalyzedRow extends ParsedRow {
  categoryId: string | null;
  categoryName: string | null;
  duplicateOf: Pick<Transaction, "id" | "date" | "payee" | "amount"> | null;
}

export type Analysis =
  | { ok: true; account: Account; rows: AnalyzedRow[]; errors: RowError[] }
  | { ok: false; error: string };

export function analyzeImport(db: Db, accountId: string, csvText: string, mapping: ImportMapping): Analysis {
  const account = listAccounts(db).find((a) => a.id === accountId);
  if (!account) return { ok: false, error: "Choose an account to import into." };
  if (account.archived) return { ok: false, error: `${account.name} is archived.` };
  if (new TextEncoder().encode(csvText).length > MAX_IMPORT_BYTES) return { ok: false, error: "The file is larger than 5 MB. Split it into smaller date ranges." };

  let table: string[][];
  try {
    table = parseCsv(csvText, mapping.delimiter);
  } catch (e) {
    if (e instanceof CsvError || e instanceof RangeError) return { ok: false, error: e.message };
    throw e;
  }
  if (table.length === 0) return { ok: false, error: "The file is empty." };
  if (table.length > MAX_IMPORT_ROWS + 1) return { ok: false, error: `The file has more than ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows. Split it into smaller date ranges.` };

  const width = Math.max(...table.map((r) => r.length));
  const columns = mapping.amountMode === "split" ? [mapping.dateColumn, mapping.debitColumn, mapping.creditColumn, mapping.payeeColumn] : [mapping.dateColumn, mapping.amountColumn, mapping.payeeColumn];
  if (columns.some((c) => !Number.isInteger(c) || c < 0 || c >= width) || mapping.memoColumn >= width) {
    return { ok: false, error: "Choose a column for the date, the amount and the payee." };
  }

  const { rows, errors } = parseRows(table, mapping, account.currency);
  const categories = new Map(listCategories(db).map((c) => [c.id, c]));
  const rules = listRules(db);
  const existing = listTransactions(db, { accountId });
  const duplicates = findDuplicates(rows, existing);

  // Rules decide categories exactly as they will on import.
  const analyzed: AnalyzedRow[] = rows.map((row) => {
    const probe: Transaction = {
      id: "probe",
      accountId,
      date: row.date,
      amount: row.amount,
      payee: row.payee,
      memo: row.memo,
      categoryId: null,
      splits: [],
      status: "cleared",
      transferGroupId: null,
      createdAt: "",
    };
    const rule = findMatchingRule(rules, probe);
    const dup = duplicates.get(row.line);
    return {
      ...row,
      categoryId: rule?.categoryId ?? null,
      categoryName: rule ? (categories.get(rule.categoryId)?.name ?? null) : null,
      duplicateOf: dup ? { id: dup.id, date: dup.date, payee: dup.payee, amount: dup.amount } : null,
    };
  });
  return { ok: true, account, rows: analyzed, errors };
}
