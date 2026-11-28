import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfirmedAction, MainCurrencyForm, RestoreForm } from "@/components/settings-forms";
import { getSettingsView } from "@/server/queries";

export const metadata: Metadata = { title: "Settings" };

const card = "space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800";
const heading = "text-base font-semibold";
const help = "text-sm text-neutral-600 dark:text-neutral-400";
const linkButton =
  "inline-block rounded-md border border-neutral-300 px-4 py-1.5 text-sm hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900";

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const view = await getSettingsView();
  return (
    <>
      <section className={card}>
        <h2 className={heading}>Main currency</h2>
        <p className={help}>Budgets and reports add up money in one currency. Accounts in other currencies are listed but left out of those totals.</p>
        <MainCurrencyForm current={view.mainCurrency} automatic={view.automaticCurrency} />
      </section>

      <section className={card}>
        <h2 className={heading}>Export</h2>
        <p className={help}>
          {view.counts.accounts} accounts, {view.counts.categories} categories and {view.counts.transactions.toLocaleString("en-US")} transactions.
        </p>
        <div className="flex flex-wrap gap-3">
          {/* Plain links: the browser downloads the file the route returns. */}
          <a href="/api/export?format=json" className={linkButton} download>
            Download full backup (.json)
          </a>
          <a href="/api/export?format=csv" className={linkButton} download>
            Download transactions (.csv)
          </a>
        </div>
        <p className="text-xs text-neutral-500">
          The backup includes everything: accounts, transactions, categories, rules, budgets, recurring schedules and settings. The CSV opens in
          any spreadsheet; split transactions appear as one row per category.
        </p>
      </section>

      <section className={card}>
        <h2 className={heading}>Restore from a backup</h2>
        <p className={help}>
          Replaces <strong>everything</strong> with the backup’s contents. The file is fully checked first; if anything in it is wrong, nothing
          changes.
        </p>
        <RestoreForm />
      </section>

      <section className="space-y-4 rounded-lg border border-red-300 p-5 dark:border-red-900">
        <h2 className={`${heading} text-red-800 dark:text-red-300`}>Danger zone</h2>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Load demo data</h3>
          <p className={help}>Replaces everything with a fictional household: four accounts, 18 months of transactions, budgets and bills.</p>
          <ConfirmedAction kind="demo" />
        </div>
        <div className="space-y-2 border-t border-red-200 pt-4 dark:border-red-900">
          <h3 className="text-sm font-medium">Delete everything</h3>
          <p className={help}>Removes all accounts, transactions, rules, budgets and schedules. Download a backup first if you might want them back.</p>
          <ConfirmedAction kind="delete" />
        </div>
      </section>
    </>
  );
}
