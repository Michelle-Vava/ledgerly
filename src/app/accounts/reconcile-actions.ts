"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import {
  ReconcileError,
  cancelReconciliation,
  completeReconciliation,
  getOpenReconciliation,
  listCompletedReconciliations,
  saveSelection,
  startReconciliation,
  undoLatestReconciliation,
} from "@/db/reconcile-repository";
import { LedgerValidationError, listAccounts, listTransactions } from "@/db/repository";
import { adjustmentTransaction, readStatement, summarize } from "@/domain/reconcile";
import { getWritableDb } from "@/server/db";

export interface ReconcileState {
  errors?: { date?: string; balance?: string; form?: string };
  message?: string;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

function ids(formData: FormData): string[] {
  try {
    const parsed: unknown = JSON.parse(text(formData, "selected") || "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export async function startReconcile(_prev: ReconcileState, formData: FormData): Promise<ReconcileState> {
  const db = await getWritableDb();
  const account = listAccounts(db).find((a) => a.id === text(formData, "accountId"));
  if (!account) return { errors: { form: "This account no longer exists." } };
  const [last] = listCompletedReconciliations(db, account.id);
  const statement = readStatement({ date: text(formData, "date"), balance: text(formData, "balance") }, account, last ?? null);
  if (!statement.ok) return { errors: statement.errors };
  try {
    startReconciliation(db, {
      id: `rec_${randomUUID()}`,
      accountId: account.id,
      statementDate: statement.statementDate,
      statementBalance: statement.statementBalance,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof ReconcileError) return { errors: { form: error.message } };
    throw error;
  }
  refresh();
  return {};
}

export async function saveReconcile(_prev: ReconcileState, formData: FormData): Promise<ReconcileState> {
  try {
    saveSelection(await getWritableDb(), text(formData, "id"), ids(formData));
  } catch (error) {
    if (error instanceof ReconcileError) return { errors: { form: error.message } };
    throw error;
  }
  refresh();
  return { message: "Progress saved. You can come back to finish later." };
}

/**
 * Finishes the reconciliation. With "adjust", any remaining difference is
 * booked as an adjustment transaction first; without it, the difference
 * must already be zero. The server recomputes the difference itself.
 */
export async function finishReconcile(_prev: ReconcileState, formData: FormData): Promise<ReconcileState> {
  const db = await getWritableDb();
  const accountId = text(formData, "accountId");
  const account = listAccounts(db).find((a) => a.id === accountId);
  const open = getOpenReconciliation(db, accountId);
  if (!account || !open || open.id !== text(formData, "id")) return { errors: { form: "This reconciliation is no longer in progress." } };

  const chosen = ids(formData);
  const { difference } = summarize(account, listTransactions(db, { accountId }), new Set(chosen), open.statementBalance);
  const now = new Date().toISOString();
  const adjustment =
    text(formData, "adjust") === "yes" && difference !== 0 ? adjustmentTransaction(account, open.statementDate, difference, { id: `tx_${randomUUID()}`, now }) : null;

  try {
    completeReconciliation(db, open.id, chosen, adjustment, now);
  } catch (error) {
    if (error instanceof ReconcileError || error instanceof LedgerValidationError) return { errors: { form: error.message } };
    throw error;
  }
  refresh();
  return { message: "Reconciled. These transactions are now locked." };
}

export async function cancelReconcile(formData: FormData): Promise<void> {
  cancelReconciliation(await getWritableDb(), text(formData, "id"));
  refresh();
}

export async function undoReconcile(formData: FormData): Promise<void> {
  undoLatestReconciliation(await getWritableDb(), text(formData, "accountId"));
  refresh();
}
