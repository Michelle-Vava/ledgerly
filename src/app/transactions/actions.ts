"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import {
  LedgerValidationError,
  getTransactionGroup,
  listAccounts,
  listCategories,
  replaceTransactions,
} from "@/db/repository";
import {
  buildTransactions,
  readFormValues,
  safeReturnPath,
  type FormErrors,
} from "@/domain/transaction-form";
import { listRules } from "@/db/category-repository";
import { findMatchingRule, isRuleEligible } from "@/domain/rules";
import { getWriter } from "@/server/db";

export interface TransactionFormState {
  errors: FormErrors;
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Creates or updates a transaction (both sides, for a transfer).
 * On success it redirects back to where the user came from; on failure it
 * returns field errors for the form to show. Everything is validated again
 * here: the browser's checks are a convenience, not a guarantee.
 */
export async function saveTransaction(
  _previous: TransactionFormState,
  formData: FormData,
): Promise<TransactionFormState> {
  const values = readFormValues(
    (name) => text(formData, name),
    (name) => formData.getAll(name).map((v) => (typeof v === "string" ? v : "")),
  );
  const editingId = text(formData, "id");
  const returnTo = safeReturnPath(text(formData, "returnTo"));
  const { db, actor } = await getWriter();

  const existing = editingId ? getTransactionGroup(db, editingId) : [];
  if (editingId && existing.length === 0) {
    return { errors: { form: "This transaction no longer exists. It may have been deleted in another tab." } };
  }
  if (existing.some((t) => t.status === "reconciled")) {
    return { errors: { form: "Reconciled transactions are locked and cannot be edited." } };
  }

  const result = buildTransactions(
    values,
    {
      accounts: new Map(listAccounts(db).map((a) => [a.id, a])),
      categories: new Map(listCategories(db).map((c) => [c.id, c])),
      newId: () => `tx_${randomUUID()}`,
      newTransferGroupId: () => `trf_${randomUUID()}`,
      now: new Date().toISOString(),
    },
    existing,
  );
  if (!result.ok) return { errors: result.errors };

  // Left as "Uncategorized"? Let the rules fill it in, the same way imports will.
  const rules = listRules(db);
  const toSave = result.transactions.map((tx) => {
    if (!isRuleEligible(tx)) return tx;
    const rule = findMatchingRule(rules, tx);
    return rule ? { ...tx, categoryId: rule.categoryId } : tx;
  });

  try {
    replaceTransactions(
      db,
      existing.map((t) => t.id),
      toSave,
      { ...actor, label: existing.length > 0 ? "Edited a transaction" : values.kind === "transfer" ? "Added a transfer" : "Added a transaction" },
    );
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return { errors: { form: error.problems.flatMap((p) => p.errors).join(" ") } };
    }
    throw error;
  }

  // Outside the try: redirect() works by throwing, and must not be caught.
  redirect(returnTo);
}

/** Deletes a transaction, and the other side too when it is a transfer. */
export async function deleteTransaction(
  _previous: TransactionFormState,
  formData: FormData,
): Promise<TransactionFormState> {
  const id = text(formData, "id");
  const returnTo = safeReturnPath(text(formData, "returnTo"));
  const { db, actor } = await getWriter();

  const rows = getTransactionGroup(db, id);
  if (rows.length > 0) {
    try {
      replaceTransactions(
        db,
        rows.map((r) => r.id),
        [],
        { ...actor, label: rows.length > 1 ? "Deleted a transfer" : "Deleted a transaction" },
      );
    } catch (error) {
      if (error instanceof LedgerValidationError) {
        return { errors: { form: error.problems.flatMap((p) => p.errors).join(" ") } };
      }
      throw error;
    }
  }
  // Already gone counts as success: deleting twice should not show an error.
  redirect(returnTo);
}
