import Link from "next/link";
import { signOut } from "@/app/auth-actions";
import { ROLE_INFO } from "@/domain/auth";
import { getSession } from "@/server/session";

/**
 * Who is signed in, to which household, with what role. Reads the session,
 * so it streams in behind a Suspense boundary in the layout. Renders nothing
 * when signed out (the sign-in pages cover the screen anyway).
 */
export async function AccountMenu() {
  const session = await getSession();
  if (!session) return null;
  return (
    <div className="mt-6 space-y-2 border-t border-neutral-200 px-3 pt-4 text-sm dark:border-neutral-800">
      <Link href="/household" className="block rounded-md hover:underline">
        <span className="block font-medium">{session.household.name}</span>
        <span className="block text-xs text-neutral-500">
          {session.user.name} · {ROLE_INFO[session.role].label}
        </span>
      </Link>
      {session.role === "viewer" && (
        <p className="rounded bg-neutral-200 px-2 py-1 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">View only: you can look, not change.</p>
      )}
      <form action={signOut}>
        <button type="submit" className="text-xs text-neutral-500 hover:underline">
          Sign out
        </button>
      </form>
    </div>
  );
}
