import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { findInvitation } from "@/db/auth-repository";
import { getSession, hashToken } from "@/server/session";
import { getAppDb } from "@/server/storage";

export const metadata: Metadata = { title: "Create an account" };

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <AuthShell title="Create your account" subtitle="Your own household to track money in, alone or together.">
      <Suspense fallback={<div className="h-72" aria-busy="true" />}>
        <Signup searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function Signup({ searchParams }: Pick<PageProps<"/signup">, "searchParams">) {
  if (await getSession()) redirect("/");
  const { invite: raw } = await searchParams;
  const invite = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  const invitation = invite ? findInvitation(getAppDb(), hashToken(invite), new Date().toISOString()) : null;
  return (
    <div className="space-y-4">
      <SignUpForm invite={invitation ? invite : ""} householdHint={invitation?.householdName ?? null} />
      <p className="text-center text-sm text-neutral-500">
        Already have an account?{" "}
        <Link href={invitation ? `/login?next=${encodeURIComponent(`/invite/${invite}`)}` : "/login"} className="font-medium underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
