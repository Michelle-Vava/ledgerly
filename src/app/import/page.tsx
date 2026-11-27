import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportWizard } from "@/components/import-wizard";
import { getImportView } from "@/server/queries";
import { undoImport } from "./actions";

export const metadata: Metadata = { title: "Import" };

export default function ImportPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Import from your bank</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Export a CSV from your bank’s website and bring it in. Nothing is saved until you press Import, and rows you already have are
          skipped. Want to try it first?{" "}
          <a href="/samples/sample-bank-export.csv" download className="underline">
            Download a sample file
          </a>{" "}
          (made-up data) and import it into Everyday Checking.
        </p>
      </header>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Import />
      </Suspense>
    </div>
  );
}

async function Import() {
  const { accounts, profiles, batches } = await getImportView();
  if (accounts.length === 0) return <p className="text-sm text-neutral-500">Create an account first.</p>;

  return (
    <>
      <ImportWizard accounts={accounts} profiles={profiles} />

      {batches.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Recent imports</h2>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{b.fileName}</span>
                  <span className="text-neutral-500"> → {b.account?.name ?? "deleted account"}</span>
                  <span className="block text-xs text-neutral-500">
                    {new Date(b.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · {b.importedCount} imported
                    {b.duplicateCount > 0 && ` · ${b.duplicateCount} duplicates skipped`}
                    {b.errorCount > 0 && ` · ${b.errorCount} unreadable`}
                    {b.remaining !== b.importedCount && ` · ${b.remaining} still unchanged`}
                  </span>
                </span>
                {b.remaining > 0 ? (
                  <form action={undoImport}>
                    <input type="hidden" name="batchId" value={b.id} />
                    <button type="submit" className="text-sm text-red-700 hover:underline dark:text-red-400" title="Removes the imported transactions you haven't edited or deleted since">
                      Undo import
                    </button>
                  </form>
                ) : (
                  <span className="text-xs text-neutral-500">Nothing left to undo</span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-neutral-500">Undo removes the imported transactions that are still as they were. Ones you have edited since are kept.</p>
        </section>
      )}
    </>
  );
}
