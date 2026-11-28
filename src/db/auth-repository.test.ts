import { beforeEach, describe, expect, it } from "vitest";
import { openAppDatabase, type AppDb } from "./app-client";
import {
  AuthError,
  acceptInvitation,
  addMember,
  createHousehold,
  createInvitation,
  createSession,
  createUser,
  deleteExpiredSessions,
  findInvitation,
  findUserByEmail,
  listMembers,
  listMemberships,
  preferredHousehold,
  removeMember,
  resolveSession,
  setRole,
  switchSessionHousehold,
} from "./auth-repository";

let db: AppDb;
const T0 = "2026-11-27T10:00:00.000Z";
const LATER = "2026-12-30T10:00:00.000Z";

function user(id: string, email: string) {
  createUser(db, { id, email, name: id, passwordHash: "scrypt$x", createdAt: T0 });
}

beforeEach(() => {
  db = openAppDatabase(":memory:");
  user("u_alex", "alex@example.com");
  user("u_sam", "sam@example.com");
  createHousehold(db, { id: "hh_shared-0001", name: "Shared", createdAt: T0 }, "u_alex");
  createHousehold(db, { id: "hh_alexonly-01", name: "Alex only", createdAt: "2026-11-27T11:00:00.000Z" }, "u_alex");
  addMember(db, "hh_shared-0001", "u_sam", "editor", T0);
});

describe("users and memberships", () => {
  it("keeps emails unique", () => {
    expect(() => user("u_dupe", "alex@example.com")).toThrow(AuthError);
    expect(findUserByEmail(db, "alex@example.com")?.id).toBe("u_alex");
  });

  it("lists households in the order they were joined", () => {
    expect(listMemberships(db, "u_alex").map((m) => [m.household.name, m.role])).toEqual([
      ["Shared", "owner"],
      ["Alex only", "owner"],
    ]);
    expect(listMembers(db, "hh_shared-0001").map((m) => m.user.id)).toEqual(["u_alex", "u_sam"]);
  });

  it("never removes or demotes the last owner", () => {
    expect(() => setRole(db, "hh_shared-0001", "u_alex", "viewer")).toThrow(/at least one owner/);
    expect(() => removeMember(db, "hh_shared-0001", "u_alex")).toThrow(/last owner/);
    setRole(db, "hh_shared-0001", "u_sam", "owner");
    setRole(db, "hh_shared-0001", "u_alex", "viewer");
    expect(listMembers(db, "hh_shared-0001").find((m) => m.user.id === "u_alex")?.role).toBe("viewer");
  });
});

describe("sessions", () => {
  beforeEach(() => createSession(db, { id: "s_hash", userId: "u_sam", householdId: "hh_shared-0001", createdAt: T0, expiresAt: "2026-12-27T10:00:00.000Z" }));

  it("resolve to the user, household and role", () => {
    expect(resolveSession(db, "s_hash", T0)).toMatchObject({ user: { email: "sam@example.com" }, household: { name: "Shared" }, role: "editor" });
    expect(resolveSession(db, "s_unknown", T0)).toBeNull();
  });

  it("stop working when they expire", () => {
    expect(resolveSession(db, "s_hash", LATER)).toBeNull();
    expect(deleteExpiredSessions(db, LATER)).toBe(1);
  });

  it("stop working for a household the user was removed from", () => {
    removeMember(db, "hh_shared-0001", "u_sam");
    expect(resolveSession(db, "s_hash", T0)).toBeNull();
  });

  it("can only switch to households the user belongs to", () => {
    expect(() => switchSessionHousehold(db, "s_hash", "u_sam", "hh_alexonly-01")).toThrow(AuthError);
  });

  it("remember the last household used", () => {
    expect(preferredHousehold(db, "u_alex")).toBe("hh_shared-0001");
    createSession(db, { id: "s_alex", userId: "u_alex", householdId: "hh_alexonly-01", createdAt: "2026-11-28T00:00:00.000Z", expiresAt: LATER });
    expect(preferredHousehold(db, "u_alex")).toBe("hh_alexonly-01");
  });
});

describe("invitations", () => {
  const invite = (tokenHash: string, expiresAt = "2026-12-04T10:00:00.000Z") =>
    createInvitation(db, { id: `inv_${tokenHash}`, householdId: "hh_alexonly-01", role: "viewer", label: "", tokenHash, createdBy: "u_alex", createdAt: T0, expiresAt });

  it("work once, with the role given", () => {
    invite("t1");
    const inv = acceptInvitation(db, "t1", "u_sam", T0);
    expect(inv.householdId).toBe("hh_alexonly-01");
    expect(listMemberships(db, "u_sam").find((m) => m.household.id === "hh_alexonly-01")?.role).toBe("viewer");
    expect(() => acceptInvitation(db, "t1", "u_sam", T0)).toThrow(/expired or was already used/);
  });

  it("expire", () => {
    invite("t2", "2026-11-28T00:00:00.000Z");
    expect(findInvitation(db, "t2", LATER)).toBeNull();
    expect(() => acceptInvitation(db, "t2", "u_sam", LATER)).toThrow(AuthError);
  });

  it("never downgrade someone who is already a member", () => {
    invite("t3");
    acceptInvitation(db, "t3", "u_alex", T0);
    expect(listMemberships(db, "u_alex").find((m) => m.household.id === "hh_alexonly-01")?.role).toBe("owner");
  });
});
