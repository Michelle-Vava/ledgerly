import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteForm, NewHouseholdForm, RemoveMemberButton, RenameHouseholdForm, RoleSelect } from "@/components/auth-forms";
import { listMembers, listMemberships, listOpenInvitations } from "@/db/auth-repository";
import { ROLE_INFO } from "@/domain/auth";
import { formatDisplayDate } from "@/lib/format";
import { requireSession } from "@/server/session";
import { getAppDb } from "@/server/storage";
import { revokeInvite, switchHousehold } from "../auth-actions";

export const metadata: Metadata = { title: "Household" };

const card = "space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800";

export default function HouseholdPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Household />
      </Suspense>
    </div>
  );
}

async function Household() {
  const session = await requireSession();
  const db = getAppDb();
  const now = new Date().toISOString();
  const members = listMembers(db, session.household.id);
  const invitations = session.role === "owner" ? listOpenInvitations(db, session.household.id, now) : [];
  const memberships = listMemberships(db, session.user.id);
  const isOwner = session.role === "owner";

  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{session.household.name}</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Your role here: {ROLE_INFO[session.role].label.toLowerCase()}. Each household keeps its own accounts, budgets and history, completely separate
          from any other.
        </p>
      </header>

      <section aria-label="Members" className={card}>
        <h2 className="text-sm font-semibold">Members</h2>
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {members.map((m) => {
            const self = m.user.id === session.user.id;
            return (
              <li key={m.user.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span>
                  <span className="font-medium">{m.user.name}</span>
                  {self && <span className="ml-1 text-neutral-500">(you)</span>}
                  <span className="block text-xs text-neutral-500">
                    {m.user.email} · member since {formatDisplayDate(m.since.slice(0, 10))}
                  </span>
                </span>
                <span className="flex items-center gap-4">
                  {isOwner ? <RoleSelect userId={m.user.id} role={m.role} disabled={false} /> : <span className="text-neutral-600 dark:text-neutral-400">{ROLE_INFO[m.role].label}</span>}
                  {(self || isOwner) && <RemoveMemberButton userId={m.user.id} self={self} name={m.user.name} />}
                </span>
              </li>
            );
          })}
        </ul>
        <dl className="grid gap-1 border-t border-neutral-200 pt-3 text-xs text-neutral-500 dark:border-neutral-800">
          {Object.values(ROLE_INFO).map((r) => (
            <div key={r.label}>
              <dt className="inline font-medium">{r.label}:</dt> <dd className="inline">{r.description}</dd>
            </div>
          ))}
        </dl>
      </section>

      {isOwner && (
        <section aria-label="Invite" className={card}>
          <h2 className="text-sm font-semibold">Invite someone</h2>
          <InviteForm />
          {invitations.length > 0 && (
            <ul className="divide-y divide-neutral-200 border-t border-neutral-200 text-sm dark:divide-neutral-800 dark:border-neutral-800">
              {invitations.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {ROLE_INFO[inv.role].label} invite{inv.label && ` · ${inv.label}`}
                    <span className="block text-xs text-neutral-500">expires {formatDisplayDate(inv.expiresAt.slice(0, 10))}</span>
                  </span>
                  <form action={revokeInvite}>
                    <input type="hidden" name="id" value={inv.id} />
                    <button type="submit" className="text-sm text-red-700 hover:underline dark:text-red-400">
                      Revoke
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {isOwner && (
        <section aria-label="Rename" className={card}>
          <h2 className="text-sm font-semibold">Household name</h2>
          <RenameHouseholdForm current={session.household.name} />
        </section>
      )}

      <section aria-label="Your households" className={card}>
        <h2 className="text-sm font-semibold">Your households</h2>
        <ul className="divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
          {memberships.map((m) => (
            <li key={m.household.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                <span className="font-medium">{m.household.name}</span>
                <span className="ml-2 text-xs text-neutral-500">{ROLE_INFO[m.role].label}</span>
              </span>
              {m.household.id === session.household.id ? (
                <span className="text-xs text-neutral-500">Current</span>
              ) : (
                <form action={switchHousehold}>
                  <input type="hidden" name="householdId" value={m.household.id} />
                  <button type="submit" className="text-sm underline">
                    Switch
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <NewHouseholdForm />
      </section>
    </>
  );
}
