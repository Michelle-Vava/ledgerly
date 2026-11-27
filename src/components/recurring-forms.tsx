"use client";

import { useActionState, useEffect, useState } from "react";
import {
  createSchedule,
  enterOccurrence,
  markOccurrencePaid,
  skipOccurrence,
  type OccurrenceState,
  type ScheduleFormState,
} from "@/app/recurring/actions";
import type { Account, Category } from "@/domain/types";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900";
const label = "text-xs font-medium text-neutral-500";
const errorText = "block text-xs text-red-700 dark:text-red-400";
const primary =
  "rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";
const secondary = "rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900";

export function ScheduleForm({ accounts, categories, today }: { accounts: Account[]; categories: Category[]; today: string }) {
  const blank = {
    name: "",
    kind: "expense",
    accountId: accounts[0]?.id ?? "",
    toAccountId: "",
    amount: "",
    categoryId: "",
    memo: "",
    unit: "month",
    interval: "1",
    startDate: today,
    endDate: "",
    weekendRule: "none",
  };
  const [v, setV] = useState(blank);
  const [state, action, saving] = useActionState(createSchedule, { errors: {} } as ScheduleFormState);
  const set = (patch: Partial<typeof blank>) => setV((prev) => ({ ...prev, ...patch }));
  const groups = [...new Set(categories.map((c) => c.group))];
  const e = state.errors;

  useEffect(() => {
    if (state.savedAt) setV(blank);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.savedAt]);

  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="space-y-1">
          <span className={label}>Type</span>
          <select name="kind" value={v.kind} onChange={(x) => set({ kind: x.target.value })} className={input}>
            <option value="expense">Bill / expense</option>
            <option value="income">Income</option>
            <option value="transfer">Transfer</option>
          </select>
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className={label}>{v.kind === "transfer" ? "Name (optional)" : "Name"}</span>
          <input name="name" value={v.name} onChange={(x) => set({ name: x.target.value })} placeholder="e.g. Rent" className={input} autoComplete="off" />
          {e.name && <span className={errorText}>{e.name}</span>}
        </label>
        <label className="space-y-1">
          <span className={label}>Amount</span>
          <input name="amount" inputMode="decimal" value={v.amount} onChange={(x) => set({ amount: x.target.value })} placeholder="0.00" className={`${input} text-right tabular-nums`} />
          {e.amount && <span className={errorText}>{e.amount}</span>}
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="space-y-1">
          <span className={label}>{v.kind === "transfer" ? "From account" : "Account"}</span>
          <select name="accountId" value={v.accountId} onChange={(x) => set({ accountId: x.target.value })} className={input}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {e.accountId && <span className={errorText}>{e.accountId}</span>}
        </label>
        {v.kind === "transfer" ? (
          <label className="space-y-1">
            <span className={label}>To account</span>
            <select name="toAccountId" value={v.toAccountId} onChange={(x) => set({ toAccountId: x.target.value })} className={input}>
              <option value="">Choose…</option>
              {accounts
                .filter((a) => a.id !== v.accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
            {e.toAccountId && <span className={errorText}>{e.toAccountId}</span>}
          </label>
        ) : (
          <label className="space-y-1">
            <span className={label}>Category</span>
            <select name="categoryId" value={v.categoryId} onChange={(x) => set({ categoryId: x.target.value })} className={input}>
              <option value="">Use rules / none</option>
              {groups.map((g) => (
                <optgroup key={g} label={g}>
                  {categories
                    .filter((c) => c.group === g)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            {e.categoryId && <span className={errorText}>{e.categoryId}</span>}
          </label>
        )}
        <div className="space-y-1">
          <span className={label}>Repeats every</span>
          <div className="flex gap-2">
            <input name="interval" type="number" min={1} max={365} value={v.interval} onChange={(x) => set({ interval: x.target.value })} className={`${input} w-16`} aria-label="Interval" />
            <select name="unit" value={v.unit} onChange={(x) => set({ unit: x.target.value })} className={input} aria-label="Unit">
              <option value="day">day(s)</option>
              <option value="week">week(s)</option>
              <option value="month">month(s)</option>
              <option value="year">year(s)</option>
            </select>
          </div>
          {(e.interval || e.unit) && <span className={errorText}>{e.interval ?? e.unit}</span>}
        </div>
        <label className="space-y-1">
          <span className={label}>If due on a weekend</span>
          <select name="weekendRule" value={v.weekendRule} onChange={(x) => set({ weekendRule: x.target.value })} className={input}>
            <option value="none">Keep the date</option>
            <option value="before">Move to Friday before</option>
            <option value="after">Move to Monday after</option>
          </select>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="space-y-1">
          <span className={label}>First due</span>
          <input type="date" name="startDate" value={v.startDate} onChange={(x) => set({ startDate: x.target.value })} className={input} />
          {e.startDate && <span className={errorText}>{e.startDate}</span>}
        </label>
        <label className="space-y-1">
          <span className={label}>Ends (optional)</span>
          <input type="date" name="endDate" value={v.endDate} onChange={(x) => set({ endDate: x.target.value })} className={input} />
          {e.endDate && <span className={errorText}>{e.endDate}</span>}
        </label>
        <label className="space-y-1">
          <span className={label}>Memo</span>
          <input name="memo" value={v.memo} onChange={(x) => set({ memo: x.target.value })} className={input} autoComplete="off" />
        </label>
        <div className="flex items-end">
          <button type="submit" disabled={saving} className={`${primary} w-full`}>
            {saving ? "Adding…" : "Add schedule"}
          </button>
        </div>
      </div>
    </form>
  );
}

/** Enter / Skip / Mark paid buttons for one upcoming occurrence. */
export function OccurrenceActions({ id, index, likelyPaymentId }: { id: string; index: number; likelyPaymentId: string | null }) {
  const [entered, enter, entering] = useActionState(enterOccurrence, {} as OccurrenceState);
  const [, skip, skipping] = useActionState(skipOccurrence, {} as OccurrenceState);
  const [marked, mark, marking] = useActionState(markOccurrencePaid, {} as OccurrenceState);
  const busy = entering || skipping || marking;
  const error = entered.error ?? marked.error;

  const hidden = (
    <>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="index" value={index} />
    </>
  );

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {likelyPaymentId ? (
        <form action={mark}>
          {hidden}
          <input type="hidden" name="transactionId" value={likelyPaymentId} />
          <button type="submit" disabled={busy} className={primary} title="Count the payment you already entered">
            Mark paid
          </button>
        </form>
      ) : (
        <form action={enter}>
          {hidden}
          <button type="submit" disabled={busy} className={primary}>
            {entering ? "Entering…" : "Enter"}
          </button>
        </form>
      )}
      <form action={skip}>
        {hidden}
        <button type="submit" disabled={busy} className={secondary}>
          Skip
        </button>
      </form>
      {error && <span className="w-full text-right text-xs text-red-700 dark:text-red-400">{error}</span>}
    </div>
  );
}
