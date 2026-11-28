/** Users, households, memberships, sessions and invitations (control plane). */
import { and, asc, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Role } from "@/domain/auth";
import type { AppDb } from "./app-client";
import { households, invitations, memberships, sessions, users } from "./app-schema";

export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface Household {
  id: string;
  name: string;
  createdAt: string;
}

export interface Membership {
  household: Household;
  role: Role;
}

/** The narrow view of the current request: who, where, and what they may do. */
export interface SessionContext {
  sessionId: string;
  user: User;
  household: Household;
  role: Role;
  expiresAt: string;
}

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

/* ---------- Users ---------- */

export function countUsers(db: AppDb): number {
  return db.select({ n: sql<number>`count(*)` }).from(users).get()?.n ?? 0;
}

export function findUserByEmail(db: AppDb, email: string): (User & { passwordHash: string }) | null {
  return db.select().from(users).where(eq(users.email, email)).get() ?? null;
}

export function createUser(db: AppDb, user: User & { passwordHash: string }): void {
  if (findUserByEmail(db, user.email)) throw new AuthError("An account with that email already exists.");
  db.insert(users).values(user).run();
}

/* ---------- Households and memberships ---------- */

export function createHousehold(db: AppDb, household: Household, ownerId: string): void {
  db.transaction(() => {
    db.insert(households).values(household).run();
    db.insert(memberships).values({ householdId: household.id, userId: ownerId, role: "owner", createdAt: household.createdAt }).run();
  });
}

export function renameHousehold(db: AppDb, householdId: string, name: string): void {
  db.update(households).set({ name }).where(eq(households.id, householdId)).run();
}

export function listMemberships(db: AppDb, userId: string): Membership[] {
  return db
    .select({ household: households, role: memberships.role })
    .from(memberships)
    .innerJoin(households, eq(households.id, memberships.householdId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(memberships.createdAt), asc(households.name))
    .all();
}

/**
 * Where to land after signing in: the household used most recently (the
 * latest session's), if still a member there; otherwise the first joined.
 */
export function preferredHousehold(db: AppDb, userId: string): string | null {
  const last = db.select({ householdId: sessions.householdId }).from(sessions).where(eq(sessions.userId, userId)).orderBy(desc(sessions.createdAt)).get();
  if (last && getRole(db, last.householdId, userId)) return last.householdId;
  return listMemberships(db, userId)[0]?.household.id ?? null;
}

export interface Member {
  user: User;
  role: Role;
  since: string;
}

export function listMembers(db: AppDb, householdId: string): Member[] {
  return db
    .select({ user: { id: users.id, email: users.email, name: users.name, createdAt: users.createdAt }, role: memberships.role, since: memberships.createdAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.householdId, householdId))
    .orderBy(asc(memberships.createdAt), asc(users.name))
    .all();
}

/** Adds a member directly (seeding, tests). People normally join through invitations. */
export function addMember(db: AppDb, householdId: string, userId: string, role: Role, now: string): void {
  if (getRole(db, householdId, userId)) throw new AuthError("Already a member of this household.");
  db.insert(memberships).values({ householdId, userId, role, createdAt: now }).run();
}

export function getRole(db: AppDb, householdId: string, userId: string): Role | null {
  return db.select({ role: memberships.role }).from(memberships).where(and(eq(memberships.householdId, householdId), eq(memberships.userId, userId))).get()?.role ?? null;
}

function ownerCount(db: AppDb, householdId: string): number {
  return db.select({ n: sql<number>`count(*)` }).from(memberships).where(and(eq(memberships.householdId, householdId), eq(memberships.role, "owner"))).get()?.n ?? 0;
}

/** Changes a member's role, never leaving a household without an owner. */
export function setRole(db: AppDb, householdId: string, userId: string, role: Role): void {
  db.transaction(() => {
    const current = getRole(db, householdId, userId);
    if (!current) throw new AuthError("That person isn't a member of this household.");
    if (current === "owner" && role !== "owner" && ownerCount(db, householdId) <= 1) {
      throw new AuthError("A household needs at least one owner. Make someone else an owner first.");
    }
    db.update(memberships).set({ role }).where(and(eq(memberships.householdId, householdId), eq(memberships.userId, userId))).run();
  });
}

/** Removes a member (or lets someone leave), never the last owner. Their sessions here end too. */
export function removeMember(db: AppDb, householdId: string, userId: string): void {
  db.transaction(() => {
    const current = getRole(db, householdId, userId);
    if (!current) return;
    if (current === "owner" && ownerCount(db, householdId) <= 1) {
      throw new AuthError("The last owner can't leave. Make someone else an owner first, or delete the household's data in Settings.");
    }
    db.delete(memberships).where(and(eq(memberships.householdId, householdId), eq(memberships.userId, userId))).run();
    db.delete(sessions).where(and(eq(sessions.householdId, householdId), eq(sessions.userId, userId))).run();
  });
}

/* ---------- Sessions ---------- */

export function createSession(db: AppDb, s: { id: string; userId: string; householdId: string; createdAt: string; expiresAt: string }): void {
  db.insert(sessions).values(s).run();
}

/**
 * Resolves a session (by token hash) into user, household and role, as of
 * `now`. Expired sessions, and sessions for a household the user has since
 * left, resolve to null.
 */
export function resolveSession(db: AppDb, sessionId: string, now: string): SessionContext | null {
  const row = db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      user: { id: users.id, email: users.email, name: users.name, createdAt: users.createdAt },
      household: households,
      role: memberships.role,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(households, eq(households.id, sessions.householdId))
    .innerJoin(memberships, and(eq(memberships.householdId, sessions.householdId), eq(memberships.userId, sessions.userId)))
    .where(eq(sessions.id, sessionId))
    .get();
  if (!row || row.expiresAt <= now) return null;
  return { sessionId: row.sessionId, user: row.user, household: row.household, role: row.role, expiresAt: row.expiresAt };
}

/** Sliding expiry: an active session stays signed in. */
export function extendSession(db: AppDb, sessionId: string, expiresAt: string): void {
  db.update(sessions).set({ expiresAt }).where(eq(sessions.id, sessionId)).run();
}

export function switchSessionHousehold(db: AppDb, sessionId: string, userId: string, householdId: string): void {
  if (!getRole(db, householdId, userId)) throw new AuthError("You're not a member of that household.");
  db.update(sessions).set({ householdId }).where(eq(sessions.id, sessionId)).run();
}

export function deleteSession(db: AppDb, sessionId: string): void {
  db.delete(sessions).where(eq(sessions.id, sessionId)).run();
}

export function deleteExpiredSessions(db: AppDb, now: string): number {
  return db.delete(sessions).where(lt(sessions.expiresAt, now)).run().changes;
}

/* ---------- Invitations ---------- */

export interface Invitation {
  id: string;
  householdId: string;
  role: Role;
  label: string;
  createdAt: string;
  expiresAt: string;
}

export function createInvitation(db: AppDb, inv: Invitation & { tokenHash: string; createdBy: string }): void {
  db.insert(invitations).values(inv).run();
}

export function listOpenInvitations(db: AppDb, householdId: string, now: string): Invitation[] {
  return db
    .select({ id: invitations.id, householdId: invitations.householdId, role: invitations.role, label: invitations.label, createdAt: invitations.createdAt, expiresAt: invitations.expiresAt })
    .from(invitations)
    .where(and(eq(invitations.householdId, householdId), isNull(invitations.acceptedAt), gt(invitations.expiresAt, now)))
    .orderBy(asc(invitations.createdAt))
    .all();
}

export function revokeInvitation(db: AppDb, householdId: string, invitationId: string): void {
  db.delete(invitations).where(and(eq(invitations.id, invitationId), eq(invitations.householdId, householdId))).run();
}

/** An unused, unexpired invitation for this token hash, with its household. */
export function findInvitation(db: AppDb, tokenHash: string, now: string): (Invitation & { householdName: string }) | null {
  const row = db
    .select({
      id: invitations.id,
      householdId: invitations.householdId,
      role: invitations.role,
      label: invitations.label,
      createdAt: invitations.createdAt,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      householdName: households.name,
    })
    .from(invitations)
    .innerJoin(households, eq(households.id, invitations.householdId))
    .where(eq(invitations.tokenHash, tokenHash))
    .get();
  if (!row || row.acceptedAt !== null || row.expiresAt <= now) return null;
  const { acceptedAt: _acceptedAt, ...invitation } = row;
  return invitation;
}

/**
 * Uses an invitation: adds the user with the invited role (or keeps a
 * stronger role they already have) and marks it used, so it works once.
 */
export function acceptInvitation(db: AppDb, tokenHash: string, userId: string, now: string): Invitation {
  return db.transaction(() => {
    const inv = findInvitation(db, tokenHash, now);
    if (!inv) throw new AuthError("This invitation has expired or was already used.");
    const existing = getRole(db, inv.householdId, userId);
    if (!existing) {
      db.insert(memberships).values({ householdId: inv.householdId, userId, role: inv.role, createdAt: now }).run();
    }
    db.update(invitations).set({ acceptedBy: userId, acceptedAt: now }).where(eq(invitations.id, inv.id)).run();
    return inv;
  });
}
