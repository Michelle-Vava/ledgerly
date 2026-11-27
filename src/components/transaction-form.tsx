"use client";

import Link from "next/link";
import { useActionState, useState, type ReactNode } from "react";
import {
  deleteTransaction,
  saveTransaction,
  type TransactionFormState,
} from "@/app/transactions/actions";
import type { SplitFormValues, TransactionFormValues, TransactionKind } from "@/domain/transaction-form";
import type { Account, Category } from "@/domain/types";
import { formatAmount, parseAmount, toDecimalString } from "@/lib/money";

interface Props {
  initial: TransactionFormValues;
  accounts: Account[];
  categories: Category[];
  /** Set when editing; absent when creating. */
  editingId?: string;
  returnTo: string;
  locked?: boolean;
}

const EMPTY_STATE: TransactionFormState = { errors: {} };

const field =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900";
const label = "text-xs font-medium text-neutral-500";

const KIND_LABELS: Record<TransactionKind, string> = {
  expense: "Expense",
  income: "Income",
  transfer: "Transfer",
};

/*
 * Every input is controlled. React 19 resets uncontrolled fields after a form
 * action runs, which would wipe what the user typed whenever the server sends
 * back a validation error.
 */
export function TransactionForm({ initial, accounts, categories, editingId, returnTo, locked = false }: Props) {
  const [values, setValues] = useState<TransactionFormValues>(initial);
  const [state, formAction, saving] = useActionState(saveTransaction, EMPTY_STATE);
  const errors = state.errors;

  const set = <K extends keyof TransactionFormValues>(key: K, value: TransactionFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const account = accounts.find((a) => a.id === values.accountId);
  const currency = account?.currency ?? "USD";
  const isTransfer = values.kind === "transfer";
  const isSplit = values.splits.length > 0;
  const groups = [...new Set(categories.map((c) => c.group))];

  const setSplit = (index: number, patch: Partial<SplitFormValues>) =>
    set(
      "splits",
      values.splits.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    );

  const startSplit = () =>
    set("splits", [
      { categoryId: values.categoryId, amount: values.amount, memo: "" },
      { categoryId: "", amount: "", memo: "" },
    ]);

  // How much of the total is not yet assigned to a split line.
  const total = parseAmount(values.amount, currency);
  const assigned = values.splits.reduce((sum, s) => sum + (parseAmount(s.amount, currency) ?? 0), 0);
  const remaining = total === null ? null : total - assigned;

  return (
    <div className="space-y-6">
      {locked && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          This transaction is reconciled against a bank statement, so it is locked.
        </p>
      )}
      {errors.form && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          {errors.form}
        </p>
      )}

      <form action={formAction} className="space-y-5" noValidate>
        {editingId && <input type="hidden" name="id" value={editingId} />}
        <input type="hidden" name="returnTo" value={returnTo} />

        <fieldset disabled={locked || saving} className="space-y-5">
          <legend className="sr-only">Transaction details</legend>

          <div role="radiogroup" aria-label="Type" className="inline-flex rounded-md border border-neutral-300 p-0.5 dark:border-neutral-700">
            {(Object.keys(KIND_LABELS) as TransactionKind[]).map((kind) => (
              <label
                key={kind}
                className={`cursor-pointer rounded px-4 py-1.5 text-sm font-medium ${
                  values.kind === kind
                    ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                    : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                <input
                  type="radio"
                  name="kind"
                  value={kind}
                  checked={values.kind === kind}
                  onChange={() => set("kind", kind)}
                  className="sr-only"
                />
                {KIND_LABELS[kind]}
              </label>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={isTransfer ? "From account" : "Account"} error={errors.accountId}>
              <select name="accountId" value={values.accountId} onChange={(e) => set("accountId", e.target.value)} className={field}>
                <option value="">Choose…</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>

            {isTransfer ? (
              <Field label="To account" error={errors.toAccountId}>
                <select name="toAccountId" value={values.toAccountId} onChange={(e) => set("toAccountId", e.target.value)} className={field}>
                  <option value="">Choose…</option>
                  {accounts
                    .filter((a) => a.id !== values.accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </Field>
            ) : (
              <Field label={values.kind === "income" ? "Received from" : "Paid to"} error={errors.payee}>
                <input name="payee" value={values.payee} onChange={(e) => set("payee", e.target.value)} className={field} autoComplete="off" />
              </Field>
            )}

            <Field label="Date" error={errors.date}>
              <input type="date" name="date" value={values.date} onChange={(e) => set("date", e.target.value)} className={field} />
            </Field>

            <Field label={`Amount (${currency})`} error={errors.amount}>
              <input
                name="amount"
                inputMode="decimal"
                value={values.amount}
                onChange={(e) => set("amount", e.target.value)}
                placeholder="0.00"
                className={`${field} text-right tabular-nums`}
                autoComplete="off"
              />
            </Field>

            {!isTransfer && !isSplit && (
              <Field label="Category" error={errors.categoryId}>
                <div className="flex gap-2">
                  <select name="categoryId" value={values.categoryId} onChange={(e) => set("categoryId", e.target.value)} className={field}>
                    <option value="">Uncategorized</option>
                    {groups.map((group) => (
                      <optgroup key={group} label={group}>
                        {categories
                          .filter((c) => c.group === group)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                  <button type="button" onClick={startSplit} className="whitespace-nowrap rounded-md border border-neutral-300 px-3 text-sm dark:border-neutral-700">
                    Split…
                  </button>
                </div>
              </Field>
            )}

            <Field label="Status">
              <select
                name="status"
                value={values.status}
                onChange={(e) => set("status", e.target.value as TransactionFormValues["status"])}
                className={field}
              >
                <option value="cleared">Cleared</option>
                <option value="pending">Pending</option>
                {values.status === "reconciled" && <option value="reconciled">Reconciled</option>}
              </select>
            </Field>
          </div>

          {!isTransfer && isSplit && (
            <section aria-label="Split" className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Split across categories</h2>
                <button type="button" onClick={() => set("splits", [])} className="text-sm text-neutral-500 hover:underline">
                  Remove split
                </button>
              </div>
              {values.splits.map((line, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr_auto]">
                  <select
                    name="splitCategory"
                    aria-label={`Line ${i + 1} category`}
                    value={line.categoryId}
                    onChange={(e) => setSplit(i, { categoryId: e.target.value })}
                    className={field}
                  >
                    <option value="">Category…</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.group} · {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    name="splitAmount"
                    aria-label={`Line ${i + 1} amount`}
                    inputMode="decimal"
                    value={line.amount}
                    onChange={(e) => setSplit(i, { amount: e.target.value })}
                    placeholder="0.00"
                    className={`${field} text-right tabular-nums`}
                  />
                  <input
                    name="splitMemo"
                    aria-label={`Line ${i + 1} memo`}
                    value={line.memo}
                    onChange={(e) => setSplit(i, { memo: e.target.value })}
                    placeholder="Memo (optional)"
                    className={field}
                  />
                  <button
                    type="button"
                    aria-label={`Remove line ${i + 1}`}
                    onClick={() => set("splits", values.splits.filter((_, j) => j !== i))}
                    className="rounded-md px-2 text-neutral-500 hover:text-red-600"
                  >
                    ✕
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between text-sm">
                <button
                  type="button"
                  onClick={() =>
                    set("splits", [
                      ...values.splits,
                      // Pre-fill the new line with whatever is still unassigned.
                      { categoryId: "", amount: remaining && remaining > 0 ? toDecimalString(remaining, currency) : "", memo: "" },
                    ])
                  }
                  className="text-neutral-600 hover:underline dark:text-neutral-400"
                >
                  + Add line
                </button>
                {remaining !== null && (
                  <span className={remaining === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
                    {remaining === 0 ? "Fully assigned" : `${formatAmount(remaining, currency)} unassigned`}
                  </span>
                )}
              </div>
              {errors.splits && <p className="text-sm text-red-700 dark:text-red-400">{errors.splits}</p>}
            </section>
          )}

          <Field label="Memo">
            <input name="memo" value={values.memo} onChange={(e) => set("memo", e.target.value)} className={field} autoComplete="off" />
          </Field>
        </fieldset>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={locked || saving}
            className="rounded-md bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
          >
            {saving ? "Saving…" : editingId ? "Save changes" : "Add transaction"}
          </button>
          <Link href={returnTo} className="text-sm text-neutral-600 hover:underline dark:text-neutral-400">
            Cancel
          </Link>
        </div>
      </form>

      {editingId && !locked && <DeleteButton id={editingId} returnTo={returnTo} isTransfer={isTransfer} />}
    </div>
  );
}

function DeleteButton({ id, returnTo, isTransfer }: { id: string; returnTo: string; isTransfer: boolean }) {
  const [state, action, deleting] = useActionState(deleteTransaction, EMPTY_STATE);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        const message = isTransfer
          ? "Delete this transfer? Both sides will be removed."
          : "Delete this transaction? This cannot be undone.";
        if (!window.confirm(message)) e.preventDefault();
      }}
      className="border-t border-neutral-200 pt-6 dark:border-neutral-800"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <button type="submit" disabled={deleting} className="text-sm font-medium text-red-700 hover:underline disabled:opacity-50 dark:text-red-400">
        {deleting ? "Deleting…" : isTransfer ? "Delete transfer" : "Delete transaction"}
      </button>
      {state.errors.form && <p className="mt-2 text-sm text-red-700 dark:text-red-400">{state.errors.form}</p>}
    </form>
  );
}

function Field({ label: text, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className={label}>{text}</span>
      {children}
      {error && <span className="block text-xs text-red-700 dark:text-red-400">{error}</span>}
    </label>
  );
}
