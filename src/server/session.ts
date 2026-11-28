/**
 * The data access layer for "who is asking?".
 *
 * Every page read and every server action resolves the session here; none
 * of them trust the browser about who the user is or what they may do. The
 * proxy (src/proxy.ts) only redirects signed-out visitors early, as a
 * convenience; this is where access is actually decided.
 */
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import {
  createSession,
  deleteSession,
  extendSession,
  resolveSession,
  type SessionContext,
} from "@/db/auth-repository";
import { hasRole, type Role } from "@/domain/auth";
import { getAppDb } from "./storage";

export const SESSION_COOKIE = "ledgerly_session";
export const SESSION_DAYS = 30;
/** Extend the session when less than this much of it is left. */
const RENEW_WHEN_LEFT_DAYS = 25;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A fresh random token (256 bits) and its hash; only the hash is stored. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

const days = (n: number) => n * 24 * 60 * 60 * 1000;

/** Signs the user in to a household: stores the session and sets the cookie. */
export async function startSession(userId: string, householdId: string): Promise<void> {
  const { token, hash } = newToken();
  const now = new Date();
  const expires = new Date(now.getTime() + days(SESSION_DAYS));
  createSession(getAppDb(), { id: hash, userId, householdId, createdAt: now.toISOString(), expiresAt: expires.toISOString() });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(getAppDb(), hashToken(token));
  jar.delete(SESSION_COOKIE);
}

/**
 * The current session, or null when signed out. Cached for the rest of the
 * request, so a page and its components resolve it once.
 */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  // Expiry is checked against the current time, so this must run per request,
  // never during prerendering.
  await connection();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = getAppDb();
  const now = new Date();
  const context = resolveSession(db, hashToken(token), now.toISOString());
  if (!context) return null;
  // Sliding expiry, written at most every few days rather than on each
  // request. The proxy renews the cookie's own expiry to match.
  if (new Date(context.expiresAt).getTime() - now.getTime() < days(RENEW_WHEN_LEFT_DAYS)) {
    extendSession(db, context.sessionId, new Date(now.getTime() + days(SESSION_DAYS)).toISOString());
  }
  return context;
});

/** The session, or a redirect to sign in. */
export async function requireSession(): Promise<SessionContext> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/**
 * The session, provided the user's role in the current household is at
 * least `minimum`. Otherwise they are sent to a page explaining why.
 */
export async function requireRole(minimum: Role): Promise<SessionContext> {
  const session = await requireSession();
  if (!hasRole(session.role, minimum)) redirect(`/forbidden?need=${minimum}`);
  return session;
}
