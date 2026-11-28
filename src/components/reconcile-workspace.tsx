"use client";

import { useActionState, useMemo, useState } from "react";
import { finishReconcile, saveReconcile, startReconcile, type ReconcileState } from "@/app/accounts/reconcile-actions";
import { formatDisplayDate } from "@/lib/format";
import { formatAmount, type CurrencyCode } from "@/lib/money";

const input = "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900";
const primary =
  "rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";
const secondary = "rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900";
const errorText = "block text-xs text-red-700 dark:text-red-400";

export function StartReconcileForm({ accountId, liability, today, currency }: { accountId: string; liability: boolean; today: string; currency: CurrencyCode }) {
  const [state, action, starting] = useActionState(startReconcile, {} as ReconcileState);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <input type="hidden" name="accountId" value={accountId} />
      <label className="space-y-1">
        <span className="text-xs font-medium text-neutral-500">Statement closing date</span>
        <input type="date" name="date" defaultValue={today} className={input} />
        {state.errors?.date && <span className={errorText}>{state.errors.date}</span>}
      </label>
      <label className="space-y-1">
        <span className="text-xs font-medium text-neutral-500">{liability ? `Amount owed on the statement (${currency})` : `Closing balance on the statement (${currency})`}</span>
        <input name="balance" inputMode="decimal" placeholder="0.00" className={`${input} text-right tabular-nums`} />
        {state.errors?.balance && <span className={errorText}>{state.errors.balance}</span>}
      </label>
      <button type="submit" disabled={starting} className={primary}>
        {starting ? "Starting…" : "Start reconciling"}
      </button>
      {state.errors?.form && <p className="text-sm text-red-700 sm:col-span-3 dark:text-red-400">{state.errors.form}</p>}
    </form>
  );
}

export interface CandidateRow {
  id: string;
  date: string;
  payee: string;
  memo: string;
  amount: number;
  pending: boolean;
}

interface WorkspaceProps {
  accountId: string;
  reconciliationId: string;
  currency: CurrencyCode;
  statementBalance: number;
  /** Shown the way the statement prints it (owed positive for cards). */
  statementBalanceLabel: string;
  reconciledBalance: number;
  candidates: CandidateRow[];
  initialSelected: string[];
}

/*
 * The live arithmetic mirrors domain/reconcile.ts `summarize`; the server
 * recomputes it on finish and refuses anything that doesn't balance.
 */
export function ReconcileWorkspace(props: WorkspaceProps) {
  const { accountId, reconciliationId, currency, statementBalance, reconciledBalance, candidates } = props;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(props.initialSelected));
  const [saveState, save, saving] = useActionState(saveReconcile, {} as ReconcileState);
  const [finishState, finish, finishing] = useActionState(finishReconcile, {} as ReconcileState);
  const money = (v: number) => formatAmount(v, currency);

  const selectedTotal = useMemo(() => candidates.filter((c) => selected.has(c.id)).reduce((s, c) => s + c.amount, 0), [candidates, selected]);
  const cleared = reconciledBalance + selectedTotal;
  const difference = statementBalance - cleared;
  const balanced = difference === 0;
  const payload = JSON.stringify([...selected]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const hidden = (
    <>
      <input type="hidden" name="id" value={reconciliationId} />
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="selected" value={payload} />
    </>
  );

  return (
    <div className="space-y-4">
      <section aria-label="Balance check" className="grid gap-4 rounded-lg border border-neutral-200 p-4 sm:grid-cols-4 dark:border-neutral-800">
        <Figure label="Statement balance" value={props.statementBalanceLabel} />
        <Figure label="Already reconciled" value={money(reconciledBalance)} />
        <Figure label={`Ticked (${selected.size})`} value={money(selectedTotal)} />
        <div>
          <div className="text-xs text-neutral-500">Difference</div>
          <div className={`mt-0.5 text-xl font-semibold ${balanced ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`} aria-live="polite">
            <span aria-hidden>{balanced ? "✓ " : "≠ "}</span>
            {money(difference)}
          </div>
          <div className="text-xs text-neutral-500">{balanced ? "Matches the statement" : "Keep ticking until this is zero"}</div>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" onClick={() => setSelected(new Set(candidates.map((c) => c.id)))} className="underline">
          Tick all
        </button>
        <button type="button" onClick={() => setSelected(new Set())} className="underline">
          Untick all
        </button>
        <span className="text-neutral-500">Cleared balance with ticked: {money(cleared)}</span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500 dark:bg-neutral-900">
            <tr>
              <th className="w-10 px-3 py-2">
                <span className="sr-only">On statement</span>
              </th>
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Payee</th>
              <th className="px-3 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {candidates.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-neutral-500">
                  No unreconciled transactions up to the statement date.
                </td>
              </tr>
            )}
            {candidates.map((c) => (
              <tr key={c.id} className={selected.has(c.id) ? "bg-emerald-50/60 dark:bg-emerald-950/20" : ""}>
                <td className="px-3 py-1.5">
                  <input type="checkbox" aria-label={`${c.payee}, ${formatDisplayDate(c.date)}, ${money(c.amount)}`} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                </td>
                <td className="whitespace-nowrap px-3 py-1.5">{formatDisplayDate(c.date)}</td>
                <td className="px-3 py-1.5">
                  {c.payee}
                  {c.pending && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Pending</span>}
                  {c.memo && <span className="block text-xs text-neutral-500">{c.memo}</span>}
                </td>
                <td className={`px-3 py-1.5 text-right tabular-nums ${c.amount < 0 ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>{money(c.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form action={finish}>
          {hidden}
          <button type="submit" disabled={!balanced || finishing} className={primary}>
            {finishing ? "Finishing…" : "Finish reconciling"}
          </button>
        </form>
        {!balanced && (
          <form
            action={finish}
            onSubmit={(e) => {
              if (!window.confirm(`Add an adjustment of ${money(difference)} so the account matches the statement? Only do this if you can't find the difference.`)) e.preventDefault();
            }}
          >
            {hidden}
            <input type="hidden" name="adjust" value="yes" />
            <button type="submit" disabled={finishing} className={secondary}>
              Finish with a {money(difference)} adjustment
            </button>
          </form>
        )}
        <form action={save}>
          {hidden}
          <button type="submit" disabled={saving} className={secondary}>
            {saving ? "Saving…" : "Save for later"}
          </button>
        </form>
      </div>
      {(finishState.errors?.form || saveState.errors?.form) && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {finishState.errors?.form ?? saveState.errors?.form}
        </p>
      )}
      {saveState.message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{saveState.message}</p>}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="mt-0.5 text-xl font-semibold">{value}</div>
    </div>
  );
}
