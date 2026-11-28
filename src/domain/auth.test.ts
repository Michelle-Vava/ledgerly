import { describe, expect, it } from "vitest";
import { hasRole, isValidEmail, normalizeEmail, passwordProblem, roleChangeProblem, validateSignup } from "./auth";

describe("roles", () => {
  it("ranks owner over editor over viewer", () => {
    expect(hasRole("owner", "editor")).toBe(true);
    expect(hasRole("editor", "editor")).toBe(true);
    expect(hasRole("viewer", "editor")).toBe(false);
    expect(hasRole("editor", "owner")).toBe(false);
  });

  it("never leaves a household without an owner", () => {
    expect(roleChangeProblem("owner", "owner", "editor", 1)).toMatch(/at least one owner/);
    expect(roleChangeProblem("owner", "owner", "editor", 2)).toBeNull();
    expect(roleChangeProblem("owner", "viewer", "owner", 1)).toBeNull();
    expect(roleChangeProblem("editor", "viewer", "editor", 1)).toMatch(/Only owners/);
  });
});

describe("sign-up", () => {
  it("tidies input and names the household when left blank", () => {
    const result = validateSignup({ name: "  Riley   Park ", email: " Riley@Example.COM ", password: "a-long-unique-passphrase", householdName: "" });
    expect(result).toEqual({
      ok: true,
      value: { name: "Riley Park", email: "riley@example.com", password: "a-long-unique-passphrase", householdName: "Riley's household" },
    });
  });

  it("explains each problem", () => {
    const result = validateSignup({ name: "", email: "not-an-email", password: "short", householdName: "x".repeat(61) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["email", "householdName", "name", "password"]);
  });

  it("rejects weak passwords and ones built from your own details", () => {
    expect(passwordProblem("short")).toMatch(/at least 10/);
    expect(passwordProblem("password123")).toMatch(/too easy/);
    expect(passwordProblem("aaaaaaaaaaaa")).toMatch(/too easy/);
    expect(passwordProblem("rivera-forever-2026", ["alex.rivera@example.com"])).toMatch(/name or email/);
    // Short fragments of a name or email don't count, or almost nothing would pass.
    expect(passwordProblem("a-long-unique-passphrase", ["al@example.com", "Al Bo"])).toBeNull();
  });

  it("checks emails loosely but sanely", () => {
    expect(normalizeEmail("  Sam@Example.com ")).toBe("sam@example.com");
    expect(isValidEmail("sam@example.com")).toBe(true);
    expect(isValidEmail("sam@example")).toBe(false);
    expect(isValidEmail("sam example@x.com")).toBe(false);
  });
});
