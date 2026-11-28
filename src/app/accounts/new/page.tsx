import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountForm } from "@/components/account-form";
import { getToday } from "@/server/queries";

export const metadata: Metadata = { title: "Add account" };

export default function NewAccountPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Add account</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <NewAccount />
      </Suspense>
    </div>
  );
}

async function NewAccount() {
  const today = await getToday();
  return <AccountForm initial={{ name: "", type: "checking", currency: "USD", openingBalance: "", openingDate: today, institution: "" }} />;
}
