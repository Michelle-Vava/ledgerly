"use client";

import { useActionState, useEffect, useState } from "react";
import { copyPreviousMonth, fillFromAverages, saveBudgetMonth, type BudgetFormState } from "@/app/budgets/actions";
import { WARNING_RATIO, type BudgetLine } from "@/domain/budgets";
import { formatAmount, parseAmount, toDecimalString, type CurrencyCode } from "@/lib/money";

const EMPTY: BudgetFormState = { errors: {} };

interface Props {
  month: string;
  currency: CurrencyCode;
  lines: BudgetLine[];
  averages: Record<string, number>;
  hasPreviousBudgets: boolean;
}

/*
 * Inputs are controlled so the Available column and totals update while
 * typing, and so a validation error never wipes what was typed.
 */
export function BudgetEditor({ month, currency, lines, averages, hasPreviousBudgets }: Props) {
  const amountsFrom = (ls: BudgetLine[]) => Object.fromEntries(ls.map((l) => [l.category.id, l.budgeted === 0 ? "" : toDecimalString(l.budgeted, currency)]));
  const rolloverFrom = (ls: BudgetLine[]) => Object.fromEntries(ls.map((l) => [l.category.id, l.rollover]));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => amountsFrom(lines));
  const [rollover, setRollover] = useState<Record<string, boolean>>(() => rolloverFrom(lines));
  const [state, action, saving] = useActionState(saveBudgetMonth, EMPTY);

  // When the saved numbers change on the server (after Save, Copy last month
  // or Fill from average), show them. Resyncing here, rather than remounting
  // the editor with a new key, keeps the "Budget saved." message on screen.
  const saved = lines.map((l) => `${l.category.id}:${l.budgeted}:${l.rollover}`).join(",");
  useEffect(() => {
    setAmounts(amountsFrom(lines));
    setRollover(rolloverFrom(lines));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const budgetOf = (id: string) => {
    const parsed = parseAmount(amounts[id] ?? "", currency);
    return parsed !== null && parsed >= 0 ? parsed : 0;
  };
  const dirty = lines.some((l) => budgetOf(l.category.id) !== l.budgeted || rollover[l.category.id] !== l.rollover);

  const groups = [...new Set(lines.map((l) => l.category.group))];
  const totalBudgeted = lines.reduce((s, l) => s + budgetOf(l.category.id), 0);
  const totalSpent = lines.reduce((s, l) => s + l.spent, 0);
  const totalAvailable = lines.reduce((s, l) => s + (rollover[l.category.id] ? l.potentialCarryIn : 0) + budgetOf(l.category.id) - l.spent, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <QuickFill month={month} action={copyPreviousMonth} label="Copy last month" disabled={!hasPreviousBudgets} />
        <QuickFill month={month} action={fillFromAverages} label="Fill from 3-month average" />
        <span className="text-xs text-neutral-500">Both only fill categories that have no budget yet.</span>
      </div>

      <form action={action} className="space-y-4">
        <input type="hidden" name="month" value={month} />
        <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500 dark:bg-neutral-900">
              <tr>
                <th className="px-4 py-2 font-medium">Category</th>
                <th className="px-4 py-2 text-right font-medium">Budgeted</th>
                <th className="px-4 py-2 text-right font-medium">Spent</th>
                <th className="px-4 py-2 text-right font-medium">Available</th>
                <th className="w-48 px-4 py-2 font-medium">Progress</th>
                <th className="px-4 py-2 text-center font-medium" title="Carry leftover money or overspending into next month">
                  Rollover
                </th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group} className="divide-y divide-neutral-200 border-t border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                <tr className="bg-neutral-50/60 dark:bg-neutral-900/60">
                  <th colSpan={6} className="px-4 py-1.5 text-left text-xs font-medium text-neutral-500">
                    {group}
                  </th>
                </tr>
                {lines
                  .filter((l) => l.category.group === group)
                  .map((line) => {
                    const id = line.category.id;
                    const budgeted = budgetOf(id);
                    const carryIn = rollover[id] ? line.potentialCarryIn : 0;
                    const available = carryIn + budgeted - line.spent;
                    const pool = carryIn + budgeted;
                    const ratio = pool > 0 ? line.spent / pool : line.spent > 0 ? Infinity : 0;
                    const tone = available < 0 ? "over" : ratio >= WARNING_RATIO ? "warning" : "ok";
                    const error = state.errors[id];
                    return (
                      <tr key={id}>
                        <td className="px-4 py-2">
                          <input type="hidden" name="categoryId" value={id} />
                          <span className="flex items-center gap-2">
                            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: line.category.color }} aria-hidden />
                            {line.category.name}
                            {line.category.archived && <span className="text-xs text-neutral-400">(archived)</span>}
                          </span>
                          {rollover[id] && line.potentialCarryIn !== 0 && (
                            <span className="ml-4.5 block text-xs text-neutral-500">
                              {formatAmount(line.potentialCarryIn, currency, { signDisplay: "always" })} carried in
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <input
                            name={`budget:${id}`}
                            aria-label={`Budget for ${line.category.name}`}
                            aria-invalid={error ? true : undefined}
                            inputMode="decimal"
                            value={amounts[id] ?? ""}
                            onChange={(e) => setAmounts({ ...amounts, [id]: e.target.value })}
                            placeholder={averages[id] ? toDecimalString(averages[id], currency) : "0.00"}
                            title={averages[id] ? `3-month average: ${formatAmount(averages[id], currency)}` : undefined}
                            className={`w-28 rounded-md border bg-white px-2 py-1 text-right tabular-nums dark:bg-neutral-900 ${
                              error ? "border-red-500" : "border-neutral-300 dark:border-neutral-700"
                            }`}
                          />
                          {error && <span className="block text-xs text-red-700 dark:text-red-400">{error}</span>}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatAmount(line.spent, currency)}</td>
                        <td
                          className={`px-4 py-2 text-right font-medium tabular-nums ${
                            tone === "over" ? "text-red-700 dark:text-red-400" : tone === "warning" ? "text-amber-700 dark:text-amber-400" : ""
                          }`}
                        >
                          {formatAmount(available, currency)}
                        </td>
                        <td className="px-4 py-2">
                          <ProgressBar ratio={ratio} tone={tone} hasBudget={pool > 0} />
                        </td>
                        <td className="px-4 py-2 text-center">
                          <input
                            type="checkbox"
                            name={`rollover:${id}`}
                            aria-label={`Roll over ${line.category.name}`}
                            checked={rollover[id] ?? false}
                            onChange={(e) => setRollover({ ...rollover, [id]: e.target.checked })}
                          />
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            ))}
            <tfoot className="border-t-2 border-neutral-300 font-semibold dark:border-neutral-700">
              <tr>
                <td className="px-4 py-2">Total</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatAmount(totalBudgeted, currency)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatAmount(totalSpent, currency)}</td>
                <td className={`px-4 py-2 text-right tabular-nums ${totalAvailable < 0 ? "text-red-700 dark:text-red-400" : ""}`}>
                  {formatAmount(totalAvailable, currency)}
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || !dirty}
            className="rounded-md bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
          >
            {saving ? "Saving…" : "Save budget"}
          </button>
          {dirty && !saving && <span className="text-sm text-amber-700 dark:text-amber-400">Unsaved changes</span>}
          {state.errors.form && <span role="alert" className="text-sm text-red-700 dark:text-red-400">{state.errors.form}</span>}
          {state.message && !dirty && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</span>}
        </div>
      </form>
    </div>
  );
}

function ProgressBar({ ratio, tone, hasBudget }: { ratio: number; tone: "ok" | "warning" | "over"; hasBudget: boolean }) {
  if (!hasBudget && ratio === 0) return <span className="text-xs text-neutral-400">No budget</span>;
  const width = Math.min(100, Math.round(ratio * 100));
  const color = tone === "over" ? "bg-red-500" : tone === "warning" ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Number.isFinite(ratio) ? Math.round(ratio * 100) : 100}
      aria-label={Number.isFinite(ratio) ? `${Math.round(ratio * 100)}% used` : "Spent without a budget"}
    >
      <div className={`h-full ${color}`} style={{ width: `${Number.isFinite(ratio) ? width : 100}%` }} />
    </div>
  );
}

function QuickFill({
  month,
  action,
  label,
  disabled = false,
}: {
  month: string;
  action: (prev: BudgetFormState, formData: FormData) => Promise<BudgetFormState>;
  label: string;
  disabled?: boolean;
}) {
  const [state, run, running] = useActionState(action, EMPTY);
  return (
    <form action={run} className="flex items-center gap-2">
      <input type="hidden" name="month" value={month} />
      <button
        type="submit"
        disabled={disabled || running}
        className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
      >
        {running ? "Working…" : label}
      </button>
      {state.message && <span className="text-xs text-emerald-700 dark:text-emerald-400">{state.message}</span>}
    </form>
  );
}
