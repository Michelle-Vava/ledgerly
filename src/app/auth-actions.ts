"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  AuthError,
  acceptInvitation,
  countUsers,
  createInvitation,
  createUser,
  findUserByEmail,
  getRole,
  listMembers,
  listMemberships,
  preferredHousehold,
  removeMember,
  renameHousehold,
  revokeInvitation,
  setRole,
  switchSessionHousehold,
} from "@/db/auth-repository";
import { isRole, normalizeEmail, roleChangeProblem, validateSignup, type SignupErrors } from "@/domain/auth";
import { safeReturnPath } from "@/domain/transaction-form";
import { setUpHousehold } from "@/server/households";
import { dummyHash, hashPassword, verifyPassword } from "@/server/password";
import { rateLimit, resetRateLimit } from "@/server/rate-limit";
import { endSession, hashToken, newToken, requireRole, requireSession, startSession } from "@/server/session";
import { getAppDb } from "@/server/storage";

export interface AuthFormState {
  errors: SignupErrors;
  /** For invitations: the link to share, shown once. */
  link?: string;
  message?: string;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

const INVITE_DAYS = 7;

/* ---------- Sign up, sign in, sign out ---------- */

export async function signUp(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = validateSignup({
    name: text(formData, "name"),
    email: text(formData, "email"),
    password: text(formData, "password"),
    householdName: text(formData, "householdName"),
  });
  if (!result.ok) return { errors: result.errors };

  const db = getAppDb();
  const firstUserEver = countUsers(db) === 0;
  const userId = `usr_${randomUUID()}`;
  try {
    createUser(db, { id: userId, email: result.value.email, name: result.value.name, passwordHash: await hashPassword(result.value.password), createdAt: new Date().toISOString() });
  } catch (error) {
    if (error instanceof AuthError) return { errors: { email: error.message } };
    throw error;
  }

  // Everyone gets a household of their own; the very first one inherits the pre-household ledger.
  let householdId = await setUpHousehold(result.value.householdName, userId, { adoptLegacy: firstUserEver });

  // Signed up from an invitation: join that household too, and start there.
  const invite = text(formData, "invite");
  if (invite) {
    try {
      householdId = acceptInvitation(db, hashToken(invite), userId, new Date().toISOString()).householdId;
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
    }
  }

  await startSession(userId, householdId);
  redirect("/");
}

export async function signIn(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = normalizeEmail(text(formData, "email"));
  const password = text(formData, "password");
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = `login:${ip}:${email}`;

  const limit = rateLimit(key, 5, 15 * 60 * 1000);
  if (!limit.allowed) return { errors: { form: `Too many attempts. Try again in ${Math.ceil(limit.retryAfter / 60)} minute(s).` } };

  const db = getAppDb();
  const user = findUserByEmail(db, email);
  // Always run one hash check, so an unknown email takes as long as a wrong password.
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash()));
  if (!user || !ok) return { errors: { form: "That email and password don't match." } };
  resetRateLimit(key);

  // Back to the household used last; someone removed from every household gets a fresh one.
  const householdId = preferredHousehold(db, user.id) ?? (await setUpHousehold(`${user.name.split(" ")[0]}'s household`, user.id, { adoptLegacy: false }));

  await startSession(user.id, householdId);
  redirect(safeReturnPath(text(formData, "next"), "/"));
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect("/login");
}

/* ---------- Households ---------- */

export async function switchHousehold(formData: FormData): Promise<void> {
  const session = await requireSession();
  try {
    switchSessionHousehold(getAppDb(), session.sessionId, session.user.id, text(formData, "householdId"));
  } catch (error) {
    if (!(error instanceof AuthError)) throw error;
  }
  redirect("/");
}

export async function createAnotherHousehold(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const session = await requireSession();
  const name = text(formData, "name").trim().replace(/\s+/g, " ");
  if (name === "" || name.length > 60) return { errors: { householdName: "Enter a name under 60 characters." } };
  const id = await setUpHousehold(name, session.user.id, { adoptLegacy: false });
  switchSessionHousehold(getAppDb(), session.sessionId, session.user.id, id);
  redirect("/");
}

export async function renameCurrentHousehold(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const session = await requireRole("owner");
  const name = text(formData, "name").trim().replace(/\s+/g, " ");
  if (name === "" || name.length > 60) return { errors: { householdName: "Enter a name under 60 characters." } };
  renameHousehold(getAppDb(), session.household.id, name);
  refresh();
  return { errors: {}, message: "Renamed." };
}

/* ---------- Members and invitations ---------- */

export async function inviteMember(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const session = await requireRole("owner");
  const role = text(formData, "role");
  if (!isRole(role)) return { errors: { form: "Choose a role." } };
  const { token, hash } = newToken();
  const now = new Date();
  createInvitation(getAppDb(), {
    id: `inv_${randomUUID()}`,
    householdId: session.household.id,
    role,
    label: text(formData, "label").trim().slice(0, 80),
    tokenHash: hash,
    createdBy: session.user.id,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  });
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  refresh();
  // The token exists only in this link; the database keeps just its hash.
  return { errors: {}, link: `${origin}/invite/${token}` };
}

export async function revokeInvite(formData: FormData): Promise<void> {
  const session = await requireRole("owner");
  revokeInvitation(getAppDb(), session.household.id, text(formData, "id"));
  refresh();
}

export async function joinWithInvite(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const session = await requireSession();
  const db = getAppDb();
  try {
    const inv = acceptInvitation(db, hashToken(text(formData, "token")), session.user.id, new Date().toISOString());
    switchSessionHousehold(db, session.sessionId, session.user.id, inv.householdId);
  } catch (error) {
    if (error instanceof AuthError) return { errors: { form: error.message } };
    throw error;
  }
  redirect("/");
}

export async function changeRole(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const session = await requireRole("owner");
  const db = getAppDb();
  const userId = text(formData, "userId");
  const role = text(formData, "role");
  if (!isRole(role)) return { errors: { form: "Choose a role." } };
  const current = getRole(db, session.household.id, userId);
  if (!current) return { errors: { form: "That person isn't a member any more." } };
  const owners = listMembers(db, session.household.id).filter((m) => m.role === "owner").length;
  const problem = roleChangeProblem(session.role, current, role, owners);
  if (problem) return { errors: { form: problem } };
  setRole(db, session.household.id, userId, role);
  refresh();
  return { errors: {}, message: "Role updated." };
}

export async function removeFromHousehold(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const session = await requireSession();
  const userId = text(formData, "userId");
  const leaving = userId === session.user.id;
  // Anyone may leave; only owners may remove someone else.
  if (!leaving && session.role !== "owner") return { errors: { form: "Only owners can remove members." } };
  try {
    removeMember(getAppDb(), session.household.id, userId);
  } catch (error) {
    if (error instanceof AuthError) return { errors: { form: error.message } };
    throw error;
  }
  if (leaving) {
    const other = listMemberships(getAppDb(), session.user.id)[0];
    if (other) {
      // The old session was tied to the household just left, so start a fresh one.
      await startSession(session.user.id, other.household.id);
      redirect("/");
    }
    await endSession();
    redirect("/login");
  }
  refresh();
  return { errors: {}, message: "Removed." };
}
