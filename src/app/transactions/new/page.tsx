import type { Metadata } from "next";
import { Suspense } from "react";
import { TransactionForm } from "@/components/transaction-form";
import { emptyFormValues, safeReturnPath } from "@/domain/transaction-form";
import { getTransactionFormOptions } from "@/server/queries";

export const metadata: Metadata = { title: "Add transaction" };

export default function NewTransactionPage({ searchParams }: PageProps<"/transactions/new">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Add transaction</h1>
      <Suspense fallback={<FormSkeleton />}>
        <NewTransaction searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewTransaction({ searchParams }: Pick<PageProps<"/transactions/new">, "searchParams">) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const { accounts, categories, today } = await getTransactionFormOptions();

  // ?account=… preselects the account when coming from its register.
  const requested = one(params.account);
  const accountId = accounts.some((a) => a.id === requested) ? requested : (accounts[0]?.id ?? "");

  if (accounts.length === 0) {
    return <p className="text-sm text-neutral-500">Create an account before adding transactions.</p>;
  }

  return (
    <TransactionForm
      initial={emptyFormValues(accountId, today)}
      accounts={accounts}
      categories={categories}
      returnTo={safeReturnPath(one(params.returnTo))}
    />
  );
}

function FormSkeleton() {
  return <div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" aria-label="Loading form" />;
}
