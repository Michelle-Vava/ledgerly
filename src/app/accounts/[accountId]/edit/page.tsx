import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccountForm } from "@/components/account-form";
import { openingBalanceForInput } from "@/domain/accounts";
import { toDecimalString } from "@/lib/money";
import { getAccountEditView } from "@/server/queries";
import { setAccountArchived } from "../../actions";

export const metadata: Metadata = { title: "Edit account" };

export default function EditAccountPage({ params }: PageProps<"/accounts/[accountId]/edit">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Edit account</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <EditAccount params={params} />
      </Suspense>
    </div>
  );
}

async function EditAccount({ params }: Pick<PageProps<"/accounts/[accountId]/edit">, "params">) {
  const { accountId } = await params;
  const view = await getAccountEditView(accountId);
  if (!view) notFound();
  const { account } = view;

  return (
    <>
      <AccountForm
        key={account.id}
        initial={{
          name: account.name,
          type: account.type,
          currency: account.currency,
          openingBalance: toDecimalString(openingBalanceForInput(account), account.currency),
          openingDate: account.openingDate,
          institution: account.institution ?? "",
        }}
        editing={{ id: account.id, transactionCount: view.transactionCount, firstTransactionDate: view.firstTransactionDate }}
      />
      <form action={setAccountArchived} className="rounded-lg border border-neutral-200 p-4 text-sm dark:border-neutral-800">
        <input type="hidden" name="id" value={account.id} />
        <input type="hidden" name="archived" value={String(!account.archived)} />
        <p className="mb-2 text-neutral-600 dark:text-neutral-400">
          {account.archived
            ? "This account is archived: hidden from pickers and imports, but its history still counts in reports and net worth."
            : "Closed this account? Archive it to hide it from pickers and imports while keeping its history."}
        </p>
        <button type="submit" className="rounded-md border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900">
          {account.archived ? "Unarchive account" : "Archive account"}
        </button>
      </form>
    </>
  );
}
