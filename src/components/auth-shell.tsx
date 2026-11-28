import type { ReactNode } from "react";

/**
 * Full-screen frame for the signed-out pages (sign in, sign up, invite). It
 * covers the app sidebar, which has nothing to show without a session.
 */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 overflow-auto bg-neutral-50 px-4 py-12 dark:bg-neutral-950">
      <div className="mx-auto w-full max-w-sm space-y-6">
        <div className="text-center">
          <div className="text-lg font-semibold tracking-tight">Ledgerly</div>
          <h1 className="mt-6 text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>}
        </div>
        <div className="rounded-lg border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">{children}</div>
      </div>
    </div>
  );
}
