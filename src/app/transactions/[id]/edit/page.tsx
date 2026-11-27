import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TransactionForm } from "@/components/transaction-form";
import { safeReturnPath } from "@/domain/transaction-form";
import { getTransactionForEdit } from "@/server/queries";

export const metadata: Metadata = { title: "Edit transaction" };

export default function EditTransactionPage({ params, searchParams }: PageProps<"/transactions/[id]/edit">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Edit transaction</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <EditTransaction params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function EditTransaction({ params, searchParams }: Pick<PageProps<"/transactions/[id]/edit">, "params" | "searchParams">) {
  const { id } = await params;
  const query = await searchParams;
  const returnTo = safeReturnPath(Array.isArray(query.returnTo) ? query.returnTo[0] : query.returnTo);

  const view = await getTransactionForEdit(id);
  if (!view) notFound();

  return (
    <TransactionForm
      // Remount when switching between transactions, so state starts fresh.
      key={id}
      initial={view.values}
      accounts={view.accounts}
      categories={view.categories}
      editingId={id}
      returnTo={returnTo}
      locked={view.locked}
    />
  );
}
