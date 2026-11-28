"use client";

import { useActionState, useState } from "react";
import {
  changeRole,
  createAnotherHousehold,
  inviteMember,
  joinWithInvite,
  removeFromHousehold,
  renameCurrentHousehold,
  signIn,
  signUp,
  type AuthFormState,
} from "@/app/auth-actions";
import { MIN_PASSWORD_LENGTH, ROLE_INFO, type Role } from "@/domain/auth";

const EMPTY: AuthFormState = { errors: {} };
const input = "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900";
const label = "text-xs font-medium text-neutral-500";
const errorText = "block text-xs text-red-700 dark:text-red-400";
const primary =
  "w-full rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";
const small =
  "rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";

function FormError({ state }: { state: AuthFormState }) {
  return state.errors.form ? (
    <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
      {state.errors.form}
    </p>
  ) : null;
}

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signIn, EMPTY);
  const [email, setEmail] = useState("");
  return (
    <form action={action} className="space-y-4">
      <FormError state={state} />
      <input type="hidden" name="next" value={next} />
      <label className="block space-y-1">
        <span className={label}>Email</span>
        <input name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
      </label>
      <label className="block space-y-1">
        <span className={label}>Password</span>
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      <button type="submit" disabled={pending} className={primary}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export function SignUpForm({ invite, householdHint }: { invite: string; householdHint: string | null }) {
  const [state, action, pending] = useActionState(signUp, EMPTY);
  const [v, setV] = useState({ name: "", email: "", householdName: "" });
  const e = state.errors;
  return (
    <form action={action} className="space-y-4">
      <FormError state={state} />
      {invite && <input type="hidden" name="invite" value={invite} />}
      <label className="block space-y-1">
        <span className={label}>Your name</span>
        <input name="name" autoComplete="name" value={v.name} onChange={(x) => setV({ ...v, name: x.target.value })} className={input} />
        {e.name && <span className={errorText}>{e.name}</span>}
      </label>
      <label className="block space-y-1">
        <span className={label}>Email</span>
        <input name="email" type="email" autoComplete="email" value={v.email} onChange={(x) => setV({ ...v, email: x.target.value })} className={input} />
        {e.email && <span className={errorText}>{e.email}</span>}
      </label>
      <div className="space-y-1">
        {/* The hint is a description, not part of the field's name: screen
            readers announce "Password", then the hint. */}
        <label className="block space-y-1">
          <span className={label}>Password</span>
          <input name="password" type="password" autoComplete="new-password" aria-describedby="password-hint" className={input} />
        </label>
        <span id="password-hint" className="block text-xs text-neutral-500">
          At least {MIN_PASSWORD_LENGTH} characters, not your name or email.
        </span>
        {e.password && <span className={errorText}>{e.password}</span>}
      </div>
      <label className="block space-y-1">
        <span className={label}>Name your household (optional)</span>
        <input name="householdName" value={v.householdName} onChange={(x) => setV({ ...v, householdName: x.target.value })} placeholder="e.g. Our home" className={input} />
        {householdHint && <span className="block text-xs text-neutral-500">You'll also join {householdHint}.</span>}
        {e.householdName && <span className={errorText}>{e.householdName}</span>}
      </label>
      <button type="submit" disabled={pending} className={primary}>
        {pending ? "Creating your account…" : "Create account"}
      </button>
    </form>
  );
}

export function JoinForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(joinWithInvite, EMPTY);
  return (
    <form action={action} className="space-y-3">
      <FormError state={state} />
      <input type="hidden" name="token" value={token} />
      <button type="submit" disabled={pending} className={primary}>
        {pending ? "Joining…" : "Join household"}
      </button>
    </form>
  );
}

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteMember, EMPTY);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className={label}>Role</span>
          <select name="role" defaultValue="editor" className={input}>
            {(Object.keys(ROLE_INFO) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_INFO[r].label}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-48 flex-1 space-y-1">
          <span className={label}>Note (optional)</span>
          <input name="label" placeholder="e.g. for Sam" className={input} />
        </label>
        <button type="submit" disabled={pending} className={small}>
          {pending ? "Creating…" : "Create invite link"}
        </button>
      </form>
      <FormError state={state} />
      {state.link && (
        <div className="space-y-1 rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/40">
          <p>Send this link to the person you're inviting. It works once and expires in 7 days. It won't be shown again.</p>
          <div className="flex gap-2">
            <input readOnly value={state.link} aria-label="Invite link" className={`${input} font-mono text-xs`} onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              className={small}
              onClick={async () => {
                await navigator.clipboard.writeText(state.link!);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RoleSelect({ userId, role, disabled }: { userId: string; role: Role; disabled: boolean }) {
  const [state, action, pending] = useActionState(changeRole, EMPTY);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="userId" value={userId} />
      <select
        name="role"
        defaultValue={role}
        disabled={disabled || pending}
        aria-label="Role"
        className="rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {(Object.keys(ROLE_INFO) as Role[]).map((r) => (
          <option key={r} value={r}>
            {ROLE_INFO[r].label}
          </option>
        ))}
      </select>
      {state.errors.form && <span className="text-xs text-red-700 dark:text-red-400">{state.errors.form}</span>}
    </form>
  );
}

export function RemoveMemberButton({ userId, self, name }: { userId: string; self: boolean; name: string }) {
  const [state, action, pending] = useActionState(removeFromHousehold, EMPTY);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(self ? "Leave this household? You'll lose access to its data." : `Remove ${name} from this household?`)) e.preventDefault();
      }}
      className="inline"
    >
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" disabled={pending} className="text-sm text-red-700 hover:underline disabled:opacity-50 dark:text-red-400">
        {self ? "Leave household" : "Remove"}
      </button>
      {state.errors.form && <span className="ml-2 text-xs text-red-700 dark:text-red-400">{state.errors.form}</span>}
    </form>
  );
}

export function RenameHouseholdForm({ current }: { current: string }) {
  const [state, action, pending] = useActionState(renameCurrentHousehold, EMPTY);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input name="name" defaultValue={current} aria-label="Household name" className={`${input} w-64`} />
      <button type="submit" disabled={pending} className={small}>
        Rename
      </button>
      {state.errors.householdName && <span className={errorText}>{state.errors.householdName}</span>}
      {state.message && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</span>}
    </form>
  );
}

export function NewHouseholdForm() {
  const [state, action, pending] = useActionState(createAnotherHousehold, EMPTY);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input name="name" placeholder="e.g. Side business" aria-label="New household name" className={`${input} w-64`} />
      <button type="submit" disabled={pending} className={small}>
        Create household
      </button>
      {state.errors.householdName && <span className={errorText}>{state.errors.householdName}</span>}
    </form>
  );
}
