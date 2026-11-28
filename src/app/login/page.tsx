import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignInForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { safeReturnPath } from "@/domain/transaction-form";
import { getSession } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthShell title="Sign in" subtitle="Welcome back.">
      <Suspense fallback={<div className="h-48" aria-busy="true" />}>
        <Login searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function Login({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { next } = await searchParams;
  const target = safeReturnPath(Array.isArray(next) ? next[0] : next, "/");
  if (await getSession()) redirect(target);
  return (
    <div className="space-y-4">
      <SignInForm next={target} />
      <p className="text-center text-sm text-neutral-500">
        New here?{" "}
        <Link href="/signup" className="font-medium underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
