"use client";

import { useActionState } from "react";
import { deleteEverything, loadDemo, restoreBackup, saveMainCurrency, type SettingsState } from "@/app/settings/actions";
import { CURRENCIES } from "@/lib/money";

const input = "rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900";
const button =
  "rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";
const danger = "rounded-md bg-red-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50";

function Result({ state }: { state: SettingsState }) {
  if (state.error) return <p role="alert" className="text-sm text-red-700 dark:text-red-400">{state.error}</p>;
  if (state.message) return <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</p>;
  return null;
}

export function MainCurrencyForm({ current, automatic }: { current: string; automatic: string }) {
  const [state, action, saving] = useActionState(saveMainCurrency, {} as SettingsState);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <select name="mainCurrency" defaultValue={current} className={input} aria-label="Main currency">
          <option value="">Automatic (currently {automatic})</option>
          {Object.values(CURRENCIES).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} · {c.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={saving} className={button}>
          Save
        </button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function RestoreForm() {
  const [state, action, restoring] = useActionState(restoreBackup, {} as SettingsState);
  return (
    <form action={action} className="space-y-3">
      <input type="file" name="file" accept="application/json,.json" className="block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-neutral-200 file:px-3 file:py-1.5 dark:file:bg-neutral-800" />
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm text-neutral-600 dark:text-neutral-400">
          Type <strong>RESTORE</strong> to replace everything:{" "}
          <input name="confirm" className={`${input} w-28`} autoComplete="off" />
        </label>
        <button type="submit" disabled={restoring} className={danger}>
          {restoring ? "Restoring…" : "Restore backup"}
        </button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function ConfirmedAction({ kind }: { kind: "demo" | "delete" }) {
  const [state, action, working] = useActionState(kind === "demo" ? loadDemo : deleteEverything, {} as SettingsState);
  const word = kind === "demo" ? "DEMO" : "DELETE";
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm text-neutral-600 dark:text-neutral-400">
          Type <strong>{word}</strong> to confirm:{" "}
          <input name="confirm" className={`${input} w-28`} autoComplete="off" />
        </label>
        <button type="submit" disabled={working} className={danger}>
          {working ? "Working…" : kind === "demo" ? "Replace with demo data" : "Delete everything"}
        </button>
      </div>
      <Result state={state} />
    </form>
  );
}
