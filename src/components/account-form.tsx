"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { deleteAccount, saveAccount, type AccountFormState } from "@/app/accounts/actions";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_INFO, type AccountType } from "@/domain/types";
import { CURRENCIES } from "@/lib/money";

const input = "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900";
const label = "text-xs font-medium text-neutral-500";
const errorText = "block text-xs text-red-700 dark:text-red-400";

export interface AccountFormValues {
  name: string;
  type: AccountType;
  currency: string;
  openingBalance: string;
  openingDate: string;
  institution: string;
}

interface Props {
  initial: AccountFormValues;
  /** Present when editing. */
  editing?: { id: string; transactionCount: number; firstTransactionDate: string | null };
}

export function AccountForm({ initial, editing }: Props) {
  const [v, setV] = useState(initial);
  const [state, action, saving] = useActionState(saveAccount, { errors: {} } as AccountFormState);
  const [deleteState, remove, deleting] = useActionState(deleteAccount, { errors: {} } as AccountFormState);
  const e = state.errors;
  const set = (patch: Partial<AccountFormValues>) => setV((prev) => ({ ...prev, ...patch }));
  const liability = ACCOUNT_TYPE_INFO[v.type].liability;
  const locked = (editing?.transactionCount ?? 0) > 0;

  return (
    <div className="space-y-6">
      {e.form && <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{e.form}</p>}
      <form action={action} className="space-y-4">
        {editing && <input type="hidden" name="id" value={editing.id} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1">
            <span className={label}>Name</span>
            <input name="name" value={v.name} onChange={(x) => set({ name: x.target.value })} placeholder="e.g. Everyday Checking" className={input} autoComplete="off" />
            {e.name && <span className={errorText}>{e.name}</span>}
          </label>
          <label className="space-y-1">
            <span className={label}>Bank or provider (optional)</span>
            <input name="institution" value={v.institution} onChange={(x) => set({ institution: x.target.value })} className={input} autoComplete="off" />
            {e.institution && <span className={errorText}>{e.institution}</span>}
          </label>
          <label className="space-y-1">
            <span className={label}>Type</span>
            <select name="type" value={v.type} onChange={(x) => set({ type: x.target.value as AccountType })} className={input}>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_INFO[t].label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={label}>Currency</span>
            <select name="currency" value={v.currency} onChange={(x) => set({ currency: x.target.value })} className={input} disabled={locked}>
              {Object.values(CURRENCIES).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
            {/* A disabled select isn't submitted; send the value anyway. */}
            {locked && <input type="hidden" name="currency" value={v.currency} />}
            {locked && <span className="block text-xs text-neutral-500">Fixed: this account already has transactions.</span>}
            {e.currency && <span className={errorText}>{e.currency}</span>}
          </label>
          <label className="space-y-1">
            <span className={label}>{liability ? "Amount owed on the opening date" : "Balance on the opening date"}</span>
            <input name="openingBalance" inputMode="decimal" value={v.openingBalance} onChange={(x) => set({ openingBalance: x.target.value })} placeholder="0.00" className={`${input} text-right tabular-nums`} />
            {liability && <span className="block text-xs text-neutral-500">Enter what you owe as a positive number.</span>}
            {e.openingBalance && <span className={errorText}>{e.openingBalance}</span>}
          </label>
          <label className="space-y-1">
            <span className={label}>Opening date</span>
            <input type="date" name="openingDate" value={v.openingDate} onChange={(x) => set({ openingDate: x.target.value })} className={input} />
            {editing?.firstTransactionDate && <span className="block text-xs text-neutral-500">First transaction: {editing.firstTransactionDate}</span>}
            {e.openingDate && <span className={errorText}>{e.openingDate}</span>}
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
          >
            {saving ? "Saving…" : editing ? "Save changes" : "Add account"}
          </button>
          <Link href={editing ? `/accounts/${editing.id}` : "/accounts"} className="text-sm text-neutral-600 hover:underline dark:text-neutral-400">
            Cancel
          </Link>
        </div>
      </form>

      {editing && editing.transactionCount === 0 && (
        <form
          action={remove}
          onSubmit={(x) => {
            if (!window.confirm("Delete this account? It has no transactions.")) x.preventDefault();
          }}
          className="border-t border-neutral-200 pt-6 dark:border-neutral-800"
        >
          <input type="hidden" name="id" value={editing.id} />
          <button type="submit" disabled={deleting} className="text-sm font-medium text-red-700 hover:underline disabled:opacity-50 dark:text-red-400">
            Delete account
          </button>
          {deleteState.errors.form && <span className="ml-3 text-sm text-red-700 dark:text-red-400">{deleteState.errors.form}</span>}
        </form>
      )}
    </div>
  );
}
