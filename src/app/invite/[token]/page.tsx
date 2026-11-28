import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { JoinForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { findInvitation } from "@/db/auth-repository";
import { ROLE_INFO } from "@/domain/auth";
import { getSession, hashToken } from "@/server/session";
import { getAppDb } from "@/server/storage";

export const metadata: Metadata = { title: "Invitation" };

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <AuthShell title="You're invited">
      <Suspense fallback={<div className="h-32" aria-busy="true" />}>
        <Invite params={params} />
      </Suspense>
    </AuthShell>
  );
}

async function Invite({ params }: Pick<PageProps<"/invite/[token]">, "params">) {
  const { token } = await params;
  // Expiry depends on the current time: per request, never prerendered.
  await connection();
  const invitation = findInvitation(getAppDb(), hashToken(token), new Date().toISOString());
  if (!invitation) {
    return (
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        This invitation has expired or was already used. Ask for a new link.{" "}
        <Link href="/login" className="underline">
          Sign in
        </Link>
      </p>
    );
  }

  const session = await getSession();
  const role = ROLE_INFO[invitation.role];
  return (
    <div className="space-y-4 text-sm">
      <p>
        Join <strong>{invitation.householdName}</strong> as <strong>{role.label.toLowerCase()}</strong>: {role.description.toLowerCase()}.
      </p>
      {session ? (
        <>
          <p className="text-neutral-500">Signed in as {session.user.email}.</p>
          <JoinForm token={token} />
        </>
      ) : (
        <div className="space-y-2">
          <Link
            href={`/signup?invite=${encodeURIComponent(token)}`}
            className="block w-full rounded-md bg-neutral-900 px-4 py-2 text-center font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
          >
            Create an account to join
          </Link>
          <Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="block text-center underline">
            I already have an account
          </Link>
        </div>
      )}
    </div>
  );
}
