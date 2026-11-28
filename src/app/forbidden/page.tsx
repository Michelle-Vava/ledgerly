import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROLE_INFO, isRole } from "@/domain/auth";
import { requireSession } from "@/server/session";

export const metadata: Metadata = { title: "Not allowed" };

export default function ForbiddenPage({ searchParams }: PageProps<"/forbidden">) {
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">You can’t make that change</h1>
      <Suspense fallback={null}>
        <Reason searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Reason({ searchParams }: Pick<PageProps<"/forbidden">, "searchParams">) {
  const session = await requireSession();
  const { need } = await searchParams;
  const needed = isRole(need) ? ROLE_INFO[need].label.toLowerCase() : "a different role";
  return (
    <div className="space-y-3 text-sm text-neutral-600 dark:text-neutral-400">
      <p>
        In <strong>{session.household.name}</strong> your role is <strong>{ROLE_INFO[session.role].label.toLowerCase()}</strong>, and this needs the{" "}
        <strong>{needed}</strong> role or higher. Nothing was changed.
      </p>
      <p>Ask an owner of the household to change your role if you need to make changes.</p>
      <Link href="/" className="inline-block underline">
        Back to the overview
      </Link>
    </div>
  );
}
