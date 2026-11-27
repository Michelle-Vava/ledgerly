"use client";

import { useActionState, useEffect, useState } from "react";
import { applyRules, createRule, type RuleFormState } from "@/app/rules/actions";
import type { Account, Category } from "@/domain/types";

const EMPTY: RuleFormState = { errors: {} };
const input =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900";
const label = "text-xs font-medium text-neutral-500";
const errorText = "block text-xs text-red-700 dark:text-red-400";

const BLANK = {
  field: "payee",
  operator: "contains",
  pattern: "",
  caseSensitive: false,
  direction: "any",
  accountId: "",
  categoryId: "",
};

export function RuleForm({ accounts, categories }: { accounts: Account[]; categories: Category[] }) {
  const [values, setValues] = useState(BLANK);
  const [state, action, saving] = useActionState(createRule, EMPTY);
  const groups = [...new Set(categories.map((c) => c.group))];

  useEffect(() => {
    if (state.savedAt) setValues(BLANK);
  }, [state.savedAt]);

  const set = (patch: Partial<typeof BLANK>) => setValues((v) => ({ ...v, ...patch }));

  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[8rem_9rem_1fr]">
        <label className="space-y-1">
          <span className={label}>When the</span>
          <select name="field" value={values.field} onChange={(e) => set({ field: e.target.value })} className={input}>
            <option value="payee">Payee</option>
            <option value="memo">Memo</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className={label}>Match</span>
          <select name="operator" value={values.operator} onChange={(e) => set({ operator: e.target.value })} className={input}>
            <option value="contains">contains</option>
            <option value="equals">is exactly</option>
            <option value="starts_with">starts with</option>
            <option value="regex">matches regex</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className={label}>Text</span>
          <input
            name="pattern"
            value={values.pattern}
            onChange={(e) => set({ pattern: e.target.value })}
            placeholder={values.operator === "regex" ? "e.g. ^(Uber|Lyft)" : "e.g. Corner Pantry"}
            className={`${input} ${values.operator === "regex" ? "font-mono" : ""}`}
            autoComplete="off"
          />
          {state.errors.pattern && <span className={errorText}>{state.errors.pattern}</span>}
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1">
          <span className={label}>Direction</span>
          <select name="direction" value={values.direction} onChange={(e) => set({ direction: e.target.value })} className={input}>
            <option value="any">Money in or out</option>
            <option value="outflow">Money out only</option>
            <option value="inflow">Money in only</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className={label}>Account</span>
          <select name="accountId" value={values.accountId} onChange={(e) => set({ accountId: e.target.value })} className={input}>
            <option value="">Any account</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {state.errors.accountId && <span className={errorText}>{state.errors.accountId}</span>}
        </label>
        <label className="space-y-1">
          <span className={label}>Then categorize as</span>
          <select name="categoryId" value={values.categoryId} onChange={(e) => set({ categoryId: e.target.value })} className={input}>
            <option value="">Choose…</option>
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
          {state.errors.categoryId && <span className={errorText}>{state.errors.categoryId}</span>}
        </label>
      </div>
      <div className="flex items-center justify-between gap-4">
        <label className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
          <input type="checkbox" name="caseSensitive" checked={values.caseSensitive} onChange={(e) => set({ caseSensitive: e.target.checked })} />
          Match upper and lower case exactly
        </label>
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          {saving ? "Adding…" : "Add rule"}
        </button>
      </div>
    </form>
  );
}

export function ApplyRulesButton({ pending }: { pending: number }) {
  const [state, action, applying] = useActionState(applyRules, EMPTY);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        disabled={applying || pending === 0}
        className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
      >
        {applying ? "Applying…" : `Categorize ${pending} transaction${pending === 1 ? "" : "s"}`}
      </button>
      {state.message && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</span>}
    </form>
  );
}
